import { Injectable, UnauthorizedException, BadRequestException, ConflictException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { ConsentKind, Prisma } from '@prisma/client';
import { randomBytes, createHash, randomUUID, randomInt, timingSafeEqual } from 'crypto';
import * as bcrypt from 'bcrypt';
import { OAuth2Client } from 'google-auth-library';
import type { StringValue } from 'ms';
import { UsersService } from '../users/users.service';
import { LoginDto } from './dto/login.dto';
import { RegisterDto } from './dto/register.dto';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { RedisService } from '../../infrastructure/redis/redis.service';
import { MailService } from '../../infrastructure/mail/mail.service';
import { SmsService } from '../../infrastructure/sms/sms.service';
import { PrivacyService } from '../privacy/privacy.service';
import { AuthAuditService } from './auth-audit.service';
import {
  AuthIdentifierDto,
  AuthIdentifierOtpDto,
  FinishSignupDto,
  ResetPasswordOtpDto,
} from './dto/auth-identifier.dto';
import { ForgotPasswordDto } from './dto/forgot-password.dto';

const RESET_TOKEN_TTL_MIN = 30;
const VERIFY_TOKEN_TTL_HOURS = 24;
const OTP_TTL_MIN = 10;
const OTP_MAX_ATTEMPTS = 5;
const OTP_FAIL_NAMESPACE = 'auth:otp:fail:';
const REFRESH_REVOKE_NAMESPACE = 'jwt:refresh:revoked:';
const REFRESH_FINGERPRINT_NAMESPACE = 'jwt:refresh:fingerprint:';
const MIN_AUTH_RESPONSE_MS = 500;
const DUMMY_PASSWORD_HASH = '$2b$10$E9Tfb2t6x4Rhnt1QO04JPOEZVeIupzta16IVTXiU/3UtoCqRuTsG2';
const SIGNUP_OTP_NS = 'auth:signup:otp:';
const SIGNUP_TICKET_NS = 'auth:signup:ticket:';
const LOGIN_OTP_NS = 'auth:login:otp:';
const RESET_OTP_NS = 'auth:reset:otp:';
const SIGNUP_TICKET_TTL_SEC = 20 * 60;

type AuthChannel = 'email' | 'phone';
type ResolvedIdentifier = {
  channel: AuthChannel;
  email?: string;
  phone?: string;
  key: string;
};

type AuthRequestContext = {
  ip?: string;
  ua?: string;
  deviceId?: string;
};

type IssuedTokens = {
  accessToken: string;
  refreshToken: string;
};

type GoogleAuthResult = IssuedTokens & {
  onboardingRequired: boolean;
  isNewUser: boolean;
};

@Injectable()
export class AuthService {
  private googleClient: OAuth2Client | null = null;

  constructor(
    private readonly users: UsersService,
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly mail: MailService,
    private readonly sms: SmsService,
    private readonly privacy: PrivacyService,
    private readonly audit: AuthAuditService,
  ) {
    const cid = this.getGoogleClientId();
    if (cid) this.googleClient = new OAuth2Client(cid);
  }

  getGoogleClientId() {
    const cid = (this.config.get<string>('GOOGLE_CLIENT_ID') ?? '').trim();
    if (!cid || cid === 'api입력칸') return '';
    // Reject misconfigured values (e.g. a database URL accidentally set as GOOGLE_CLIENT_ID).
    if (!/^\d+-[a-z0-9]+\.apps\.googleusercontent\.com$/i.test(cid)) {
      return '';
    }
    return cid;
  }

  async register(dto: RegisterDto, ctx: AuthRequestContext = {}) {
    const email = this.normalizeEmail(dto.email);

    try {
      const exists = await this.users.findByEmail(email);
      if (exists?.deletedAt) {
        throw new ConflictException('email already used');
      }
      if (exists && exists.emailVerifiedAt) {
        throw new ConflictException('email already used');
      }

      // Unverified account retry: refresh password + resend OTP (enumeration-safer than conflict).
      if (exists && !exists.emailVerifiedAt) {
        const passwordHash = await bcrypt.hash(dto.password, 10);
        await this.prisma.user.update({
          where: { id: exists.id },
          data: {
            passwordHash,
            name: dto.name.trim() || exists.name,
          },
        });
        await this.prisma.onboardingSession.upsert({
          where: { userId: exists.id },
          update: {
            entryPoint: 'email',
            currentStep: 'verify',
            screensViewed: ['account', 'verify'],
            draft: { email },
            completedAt: null,
          },
          create: {
            userId: exists.id,
            entryPoint: 'email',
            currentStep: 'verify',
            screensViewed: ['account', 'verify'],
            draft: { email },
          },
        });
        await this.issueEmailOtp(exists.id, email);
        await this.audit.record({
          userId: exists.id,
          email,
          eventType: 'auth.register',
          success: true,
          ipAddress: ctx.ip,
          userAgent: ctx.ua,
          metadata: { role: exists.role, emailVerificationRequired: true, resumed: true },
        });
        return { ok: true, email, emailVerificationRequired: true };
      }

      const role = dto.role ?? 'STUDENT';
      let childOfUserId: string | null = null;
      if (role === 'PARENT') {
        if (!dto.childEmail) {
          throw new BadRequestException('childEmail required for PARENT role');
        }
        const child = await this.users.findByEmail(this.normalizeEmail(dto.childEmail));
        if (!child) {
          throw new BadRequestException('child account not found — student must register first');
        }
        childOfUserId = child.id;
      }

      let tenantId: string | null = null;
      if (role === 'TEACHER' && dto.tenantCode) {
        const tenant = await this.prisma.tenant.findUnique({
          where: { joinToken: this.normalizeTenantJoinToken(dto.tenantCode) },
          select: { id: true, status: true },
        });
        if (!tenant || tenant.status !== 'active') {
          throw new BadRequestException('invalid institute invite code');
        }
        tenantId = tenant.id;
      }

      const isStudent = role === 'STUDENT';
      const examDate =
        isStudent && dto.examDate ? new Date(dto.examDate) : new Date('2027-02-14');
      const targetGrade = isStudent ? (dto.targetGrade ?? 3) : 1;
      const gradeLevel = isStudent ? dto.gradeLevel : undefined;
      const studyGoal = isStudent ? dto.studyGoal : undefined;
      const passwordHash = await bcrypt.hash(dto.password, 10);

      const user = await this.users.create({
        email,
        passwordHash,
        name: dto.name.trim(),
        role,
        examDate,
        targetGrade,
        emailVerifiedAt: null,
        ...(gradeLevel ? { gradeLevel } : {}),
        ...(studyGoal ? { studyGoal } : {}),
        ...(childOfUserId ? { childOfUserId } : {}),
        ...(tenantId ? { tenantId } : {}),
      });

      await this.privacy.grantInitial(user.id, {
        ipAddress: ctx.ip,
        userAgent: ctx.ua,
      });

      await this.prisma.onboardingSession.upsert({
        where: { userId: user.id },
        update: {
          entryPoint: 'email',
          currentStep: 'verify',
          screensViewed: ['account', 'verify'],
          draft: { email },
          completedAt: null,
        },
        create: {
          userId: user.id,
          entryPoint: 'email',
          currentStep: 'verify',
          screensViewed: ['account', 'verify'],
          draft: { email },
        },
      });

      await this.issueEmailOtp(user.id, email);

      await this.audit.record({
        userId: user.id,
        email,
        eventType: 'auth.register',
        success: true,
        ipAddress: ctx.ip,
        userAgent: ctx.ua,
        metadata: { role, emailVerificationRequired: true },
      });

      return {
        ok: true,
        email,
        emailVerificationRequired: true,
      };
    } catch (error) {
      await this.audit.record({
        email,
        eventType: 'auth.register',
        success: false,
        failureReason: this.errorMessage(error),
        ipAddress: ctx.ip,
        userAgent: ctx.ua,
        metadata: { role: dto.role ?? 'STUDENT' },
      });
      throw error;
    }
  }

  async login(dto: LoginDto, ctx: AuthRequestContext = {}) {
    const identifier = this.resolveIdentifier(dto);

    return this.withMinDuration(MIN_AUTH_RESPONSE_MS, async () => {
      const user = await this.findUserByIdentifier(identifier);
      const passwordHash = user?.passwordHash ?? DUMMY_PASSWORD_HASH;
      const passwordMatches = await bcrypt.compare(dto.password, passwordHash);

      if (!user || user.deletedAt || !passwordMatches) {
        await this.audit.record({
          userId: user?.id ?? null,
          email: identifier.email ?? null,
          eventType: 'auth.login',
          success: false,
          failureReason: 'invalid credentials',
          ipAddress: ctx.ip,
          userAgent: ctx.ua,
          metadata: { channel: identifier.channel },
        });
        throw new UnauthorizedException('invalid credentials');
      }

      if (!this.isIdentifierVerified(user, identifier.channel)) {
        await this.audit.record({
          userId: user.id,
          email: user.email,
          eventType: 'auth.login',
          success: false,
          failureReason: identifier.channel === 'email' ? 'EMAIL_NOT_VERIFIED' : 'PHONE_NOT_VERIFIED',
          ipAddress: ctx.ip,
          userAgent: ctx.ua,
        });
        throw new UnauthorizedException({
          message: identifier.channel === 'email' ? 'EMAIL_NOT_VERIFIED' : 'PHONE_NOT_VERIFIED',
          code: identifier.channel === 'email' ? 'EMAIL_NOT_VERIFIED' : 'PHONE_NOT_VERIFIED',
        });
      }

      void this.audit.record({
        userId: user.id,
        email: user.email,
        eventType: 'auth.login',
        success: true,
        ipAddress: ctx.ip,
        userAgent: ctx.ua,
        metadata: { channel: identifier.channel, method: 'password' },
      }).catch(() => undefined);

      return this.issueTokens(user.id, ctx);
    });
  }

  async requestSignupOtp(dto: AuthIdentifierDto, ctx: AuthRequestContext = {}) {
    const identifier = this.resolveIdentifier(dto);
    return this.withMinDuration(MIN_AUTH_RESPONSE_MS, async () => {
      const existing = await this.findUserByIdentifier(identifier);
      if (existing && !existing.deletedAt && this.isIdentifierVerified(existing, identifier.channel)) {
        await this.audit.record({
          userId: existing.id,
          email: identifier.email ?? existing.email,
          eventType: 'auth.request-signup-otp',
          success: true,
          ipAddress: ctx.ip,
          userAgent: ctx.ua,
          metadata: { channel: identifier.channel, alreadyRegistered: true },
        });
        return { ok: true };
      }

      await this.issueChannelOtp(`${SIGNUP_OTP_NS}${identifier.key}`, identifier);
      await this.audit.record({
        userId: existing?.id ?? null,
        email: identifier.email ?? null,
        eventType: 'auth.request-signup-otp',
        success: true,
        ipAddress: ctx.ip,
        userAgent: ctx.ua,
        metadata: { channel: identifier.channel },
      });
      return { ok: true };
    });
  }

  async verifySignupOtp(dto: AuthIdentifierOtpDto, ctx: AuthRequestContext = {}) {
    const identifier = this.resolveIdentifier(dto);
    return this.withMinDuration(MIN_AUTH_RESPONSE_MS, async () => {
      await this.assertChannelOtp(`${SIGNUP_OTP_NS}${identifier.key}`, dto.code, identifier.key);
      const ticket = randomUUID();
      await this.redis.set(
        `${SIGNUP_TICKET_NS}${ticket}`,
        JSON.stringify({ channel: identifier.channel, email: identifier.email ?? null, phone: identifier.phone ?? null }),
        SIGNUP_TICKET_TTL_SEC,
      );
      await this.audit.record({
        email: identifier.email ?? null,
        eventType: 'auth.verify-signup-otp',
        success: true,
        ipAddress: ctx.ip,
        userAgent: ctx.ua,
        metadata: { channel: identifier.channel },
      });
      return { ok: true, ticket };
    });
  }

  async finishSignup(dto: FinishSignupDto, ctx: AuthRequestContext = {}) {
    const name = dto.name.trim();
    if (!name) throw new BadRequestException('name cannot be empty');

    return this.withMinDuration(MIN_AUTH_RESPONSE_MS, async () => {
      const raw = await this.redis.get(`${SIGNUP_TICKET_NS}${dto.ticket}`);
      if (!raw) throw new BadRequestException('signup session expired — verify again');
      let ticket: { channel: AuthChannel; email: string | null; phone: string | null };
      try {
        ticket = JSON.parse(raw) as { channel: AuthChannel; email: string | null; phone: string | null };
      } catch {
        throw new BadRequestException('signup session expired — verify again');
      }
      const identifier: ResolvedIdentifier = {
        channel: ticket.channel,
        email: ticket.email ?? undefined,
        phone: ticket.phone ?? undefined,
        key: ticket.channel === 'phone' ? `phone:${ticket.phone}` : `email:${ticket.email}`,
      };

      const existing = await this.findUserByIdentifier(identifier);
      if (existing && !existing.deletedAt && this.isIdentifierVerified(existing, identifier.channel) && existing.passwordHash) {
        throw new ConflictException(identifier.channel === 'phone' ? 'phone already used' : 'email already used');
      }

      const passwordHash = await bcrypt.hash(dto.password, 10);
      const now = new Date();
      let user;
      try {
        user = existing && !existing.deletedAt
          ? await this.prisma.user.update({
              where: { id: existing.id },
              data: {
                name,
                passwordHash,
                ...(identifier.email ? { email: identifier.email, emailVerifiedAt: now } : {}),
                ...(identifier.phone ? { phone: identifier.phone, phoneVerifiedAt: now } : {}),
              },
            })
          : await this.users.create({
              email: identifier.email ?? null,
              phone: identifier.phone ?? null,
              passwordHash,
              name,
              role: 'STUDENT',
              country: 'IN',
              examDate: new Date('2027-02-14'),
              targetGrade: 3,
              emailVerifiedAt: identifier.channel === 'email' ? now : null,
              phoneVerifiedAt: identifier.channel === 'phone' ? now : null,
            });
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
          throw new ConflictException(identifier.channel === 'phone' ? 'phone already used' : 'email already used');
        }
        throw error;
      }

      if (!existing) {
        await this.privacy.grantInitial(user.id, { ipAddress: ctx.ip, userAgent: ctx.ua });
      }

      await this.prisma.onboardingSession.upsert({
        where: { userId: user.id },
        update: {
          entryPoint: identifier.channel,
          currentStep: 'role',
          screensViewed: ['verify', 'name', 'password', 'role'],
          draft: { name, email: identifier.email ?? null, phone: identifier.phone ?? null },
          completedAt: null,
        },
        create: {
          userId: user.id,
          entryPoint: identifier.channel,
          currentStep: 'role',
          screensViewed: ['verify', 'name', 'password', 'role'],
          draft: { name, email: identifier.email ?? null, phone: identifier.phone ?? null },
        },
      });

      await this.redis.del(`${SIGNUP_TICKET_NS}${dto.ticket}`);
      await this.audit.record({
        userId: user.id,
        email: user.email,
        eventType: 'auth.finish-signup',
        success: true,
        ipAddress: ctx.ip,
        userAgent: ctx.ua,
        metadata: { channel: identifier.channel },
      });

      return {
        ok: true,
        ...await this.issueTokens(user.id, ctx),
      };
    });
  }

  async requestLoginOtp(dto: AuthIdentifierDto, ctx: AuthRequestContext = {}) {
    const identifier = this.resolveIdentifier(dto);
    return this.withMinDuration(MIN_AUTH_RESPONSE_MS, async () => {
      const user = await this.findUserByIdentifier(identifier);
      if (user && !user.deletedAt && this.isIdentifierVerified(user, identifier.channel)) {
        await this.issueChannelOtp(`${LOGIN_OTP_NS}${identifier.key}`, identifier);
      }
      await this.audit.record({
        userId: user?.id ?? null,
        email: identifier.email ?? user?.email ?? null,
        eventType: 'auth.request-login-otp',
        success: true,
        ipAddress: ctx.ip,
        userAgent: ctx.ua,
        metadata: { channel: identifier.channel },
      });
      return { ok: true };
    });
  }

  async verifyLoginOtp(dto: AuthIdentifierOtpDto, ctx: AuthRequestContext = {}) {
    const identifier = this.resolveIdentifier(dto);
    return this.withMinDuration(MIN_AUTH_RESPONSE_MS, async () => {
      const user = await this.findUserByIdentifier(identifier);
      if (!user || user.deletedAt || !this.isIdentifierVerified(user, identifier.channel)) {
        throw new UnauthorizedException('invalid or expired code');
      }
      await this.assertChannelOtp(`${LOGIN_OTP_NS}${identifier.key}`, dto.code, identifier.key);
      void this.audit.record({
        userId: user.id,
        email: user.email,
        eventType: 'auth.login',
        success: true,
        ipAddress: ctx.ip,
        userAgent: ctx.ua,
        metadata: { channel: identifier.channel, method: 'otp' },
      }).catch(() => undefined);
      return this.issueTokens(user.id, ctx);
    });
  }

  async refresh(token: string, ctx: AuthRequestContext = {}) {
    let payload: any;
    try {
      payload = await this.jwt.verifyAsync(token, {
        secret: this.config.get<string>('jwt.refreshSecret'),
      });
    } catch {
      await this.audit.record({
        eventType: 'auth.refresh',
        success: false,
        failureReason: 'invalid refresh token',
        ipAddress: ctx.ip,
        userAgent: ctx.ua,
      });
      throw new UnauthorizedException('invalid refresh token');
    }

    if (payload?.type !== 'refresh' || !payload?.jti) {
      await this.audit.record({
        userId: payload?.sub ?? null,
        eventType: 'auth.refresh',
        success: false,
        failureReason: 'invalid refresh token',
        ipAddress: ctx.ip,
        userAgent: ctx.ua,
      });
      throw new UnauthorizedException('invalid refresh token');
    }

    if (await this.redis.exists(`${REFRESH_REVOKE_NAMESPACE}${payload.jti}`)) {
      await this.audit.record({
        userId: payload.sub,
        eventType: 'auth.refresh',
        success: false,
        failureReason: 'refresh token revoked',
        ipAddress: ctx.ip,
        userAgent: ctx.ua,
      });
      throw new UnauthorizedException('refresh token revoked');
    }

    const fingerprintKey = `${REFRESH_FINGERPRINT_NAMESPACE}${payload.jti}`;
    const storedFingerprint = await this.redis.get(fingerprintKey);
    const presentedFingerprint = this.refreshTokenFingerprint(ctx);
    const allowDevRefreshRecovery = this.allowDevRefreshRecovery();
    if (storedFingerprint && storedFingerprint !== presentedFingerprint) {
      await this.audit.record({
        userId: payload.sub,
        eventType: 'auth.refresh',
        success: false,
        failureReason: 'refresh token fingerprint mismatch',
        ipAddress: ctx.ip,
        userAgent: ctx.ua,
        metadata: { hasStoredFingerprint: !!storedFingerprint, hasDeviceId: !!ctx.deviceId },
      });
      throw new UnauthorizedException('invalid refresh token');
    }
    if (!storedFingerprint && !allowDevRefreshRecovery) {
      await this.audit.record({
        userId: payload.sub,
        eventType: 'auth.refresh',
        success: false,
        failureReason: 'refresh token fingerprint missing',
        ipAddress: ctx.ip,
        userAgent: ctx.ua,
        metadata: { hasDeviceId: !!ctx.deviceId },
      });
      throw new UnauthorizedException('invalid refresh token');
    }

    const user = await this.prisma.user.findUnique({
      where: { id: payload.sub },
      select: { id: true, email: true, deletedAt: true },
    });
    if (!user || user.deletedAt) {
      await this.audit.record({
        userId: payload.sub,
        email: user?.email ?? null,
        eventType: 'auth.refresh',
        success: false,
        failureReason: 'account unavailable',
        ipAddress: ctx.ip,
        userAgent: ctx.ua,
      });
      throw new UnauthorizedException('invalid refresh token');
    }
    const now = Math.floor(Date.now() / 1000);
    const remainSec = Math.max(60, (payload.exp ?? now) - now);
    await this.redis.set(`${REFRESH_REVOKE_NAMESPACE}${payload.jti}`, '1', remainSec);
    await this.redis.del(fingerprintKey);

    await this.audit.record({
      userId: user.id,
      email: user.email,
      eventType: 'auth.refresh',
      success: true,
      ipAddress: ctx.ip,
      userAgent: ctx.ua,
      metadata: { recoveredAfterRedisReset: !storedFingerprint && allowDevRefreshRecovery },
    });

    return this.issueTokens(user.id, ctx);
  }

  async logout(token: string, ctx: AuthRequestContext = {}) {
    let userId: string | null = null;
    if (token) {
      try {
        const payload: any = this.jwt.decode(token);
        userId = payload?.sub ?? null;
        if (payload?.jti && payload?.exp) {
          const now = Math.floor(Date.now() / 1000);
          const ttl = Math.max(60, payload.exp - now);
          await this.redis.set(`${REFRESH_REVOKE_NAMESPACE}${payload.jti}`, '1', ttl);
          await this.redis.del(`${REFRESH_FINGERPRINT_NAMESPACE}${payload.jti}`);
        }
      } catch {
        userId = null;
      }
    }

    await this.audit.record({
      userId,
      eventType: 'auth.logout',
      success: true,
      ipAddress: ctx.ip,
      userAgent: ctx.ua,
      metadata: { hadToken: !!token },
    });

    return { ok: true };
  }

  async signInWithGoogle(idToken: string, ctx: AuthRequestContext = {}): Promise<GoogleAuthResult> {
    if (!this.googleClient) {
      await this.audit.record({
        eventType: 'auth.google',
        success: false,
        failureReason: 'google sign-in not configured',
        ipAddress: ctx.ip,
        userAgent: ctx.ua,
      });
      throw new UnauthorizedException('Google sign-in not configured (GOOGLE_CLIENT_ID missing)');
    }

    let payload: any;
    try {
      const audience = this.getGoogleClientId();
      if (!audience) {
        throw new UnauthorizedException('Google sign-in not configured (GOOGLE_CLIENT_ID missing)');
      }
      const ticket = await this.googleClient.verifyIdToken({
        idToken,
        audience,
      });
      payload = ticket.getPayload();
    } catch (error) {
      if (error instanceof UnauthorizedException) throw error;
      await this.audit.record({
        eventType: 'auth.google',
        success: false,
        failureReason: 'invalid Google ID token',
        ipAddress: ctx.ip,
        userAgent: ctx.ua,
      });
      throw new UnauthorizedException('invalid Google ID token');
    }

    if (!payload?.email || !payload.email_verified) {
      await this.audit.record({
        email: payload?.email ?? null,
        eventType: 'auth.google',
        success: false,
        failureReason: 'email not verified by Google',
        ipAddress: ctx.ip,
        userAgent: ctx.ua,
      });
      throw new UnauthorizedException('email not verified by Google');
    }

    const email = this.normalizeEmail(payload.email);
    const googleName = this.googleProfileName(payload, email);
    let created = false;
    let user = await this.users.findByEmail(email);
    let onboardingSession: {
      currentStep: string;
      completedAt: Date | null;
      draft: Prisma.JsonValue | null;
    } | null = null;

    if (user?.deletedAt) {
      await this.audit.record({
        userId: user.id,
        email,
        eventType: 'auth.google',
        success: false,
        failureReason: 'account unavailable',
        ipAddress: ctx.ip,
        userAgent: ctx.ua,
      });
      throw new UnauthorizedException('account unavailable');
    }

    if (!user) {
      created = true;
      const placeholderExam = new Date();
      placeholderExam.setFullYear(placeholderExam.getFullYear() + 1);
      user = await this.users.create({
        email,
        passwordHash: await bcrypt.hash(`google:${payload.sub}:${Date.now()}`, 10),
        name: googleName,
        examDate: placeholderExam,
        targetGrade: 1,
        country: 'IN',
        gradeLevel: 'CLASS_11',
        emailVerifiedAt: new Date(),
      });

      await this.privacy.grantInitial(user.id, {
        ipAddress: ctx.ip,
        userAgent: ctx.ua,
      });
    } else {
      if (!user.emailVerifiedAt) {
        user = await this.prisma.user.update({
          where: { id: user.id },
          data: { emailVerifiedAt: new Date() },
        });
      }
      if (!(await this.privacy.isActive(user.id, ConsentKind.DATA_PROCESSING))) {
        await this.privacy.grant(user.id, ConsentKind.DATA_PROCESSING, {
          ip: ctx.ip,
          ua: ctx.ua,
        });
      }
      onboardingSession = await this.prisma.onboardingSession.findUnique({
        where: { userId: user.id },
        select: { currentStep: true, completedAt: true, draft: true },
      });
      if (this.shouldSyncGoogleName(user.name, googleName, email, onboardingSession?.completedAt ?? null)) {
        user = await this.prisma.user.update({
          where: { id: user.id },
          data: { name: googleName },
        });
      }
    }

    await this.audit.record({
      userId: user.id,
      email,
      eventType: 'auth.google',
      success: true,
      ipAddress: ctx.ip,
      userAgent: ctx.ua,
      metadata: { created },
    });

    let onboardingRequired = false;

    if (created) {
      await this.prisma.onboardingSession.upsert({
        where: { userId: user.id },
        update: {
          entryPoint: 'google',
          currentStep: 'role',
          screensViewed: ['account', 'role'],
          draft: { email, name: googleName },
          completedAt: null,
        },
        create: {
          userId: user.id,
          entryPoint: 'google',
          currentStep: 'role',
          screensViewed: ['account', 'role'],
          draft: { email, name: googleName },
        },
      });
      onboardingRequired = true;
    } else {
      onboardingRequired = !!onboardingSession && !onboardingSession.completedAt && onboardingSession.currentStep !== 'done';
      if (onboardingRequired && onboardingSession) {
        const existingDraft =
          onboardingSession.draft && typeof onboardingSession.draft === 'object' && !Array.isArray(onboardingSession.draft)
            ? onboardingSession.draft as Record<string, unknown>
            : {};
        await this.prisma.onboardingSession.update({
          where: { userId: user.id },
          data: {
            entryPoint: 'google',
            draft: { ...existingDraft, email, name: googleName },
          },
        }).catch(() => undefined);
      }
    }

    return {
      ...await this.issueTokens(user.id, ctx),
      onboardingRequired,
      isNewUser: created,
    };
  }

  async forgotPassword(dto: ForgotPasswordDto, requestIp?: string, ctx: AuthRequestContext = {}) {
    const identifier = this.resolveIdentifier(dto);

    return this.withMinDuration(MIN_AUTH_RESPONSE_MS, async () => {
      const user = await this.findUserByIdentifier(identifier);
      if (user && !user.deletedAt) {
        if (identifier.channel === 'email' && user.email) {
          const raw = randomBytes(32).toString('hex');
          const tokenHash = createHash('sha256').update(raw).digest('hex');
          const expiresAt = new Date(Date.now() + RESET_TOKEN_TTL_MIN * 60 * 1000);

          await this.prisma.$transaction(async (tx) => {
            await tx.passwordResetToken.updateMany({
              where: { userId: user.id, usedAt: null },
              data: { usedAt: new Date() },
            });
            await tx.passwordResetToken.create({
              data: { userId: user.id, tokenHash, expiresAt, requestIp },
            });
          });

          await this.mail.sendPasswordResetEmail(user.email, raw);
        } else if (identifier.channel === 'phone' && identifier.phone) {
          await this.issueChannelOtp(`${RESET_OTP_NS}${identifier.key}`, identifier);
        }
      }

      await this.audit.record({
        userId: user?.id ?? null,
        email: identifier.email ?? user?.email ?? null,
        eventType: 'auth.forgot-password',
        success: true,
        ipAddress: ctx.ip,
        userAgent: ctx.ua,
        metadata: { channel: identifier.channel },
      });

      return { ok: true, channel: identifier.channel };
    });
  }

  async resetPasswordWithOtp(dto: ResetPasswordOtpDto, ctx: AuthRequestContext = {}) {
    const identifier = this.resolveIdentifier(dto);
    return this.withMinDuration(MIN_AUTH_RESPONSE_MS, async () => {
      const user = await this.findUserByIdentifier(identifier);
      if (!user || user.deletedAt) {
        throw new BadRequestException('invalid or expired code');
      }
      await this.assertChannelOtp(`${RESET_OTP_NS}${identifier.key}`, dto.code, identifier.key);
      const passwordHash = await bcrypt.hash(dto.password, 10);
      await this.prisma.user.update({
        where: { id: user.id },
        data: { passwordHash },
      });
      await this.audit.record({
        userId: user.id,
        email: user.email,
        eventType: 'auth.reset-password',
        success: true,
        ipAddress: ctx.ip,
        userAgent: ctx.ua,
        metadata: { channel: identifier.channel, method: 'otp' },
      });
      return { ok: true };
    });
  }

  async issuePasswordSetupEmail(userId: string, email: string, requestIp?: string) {
    const raw = randomBytes(32).toString('hex');
    const tokenHash = createHash('sha256').update(raw).digest('hex');
    const expiresAt = new Date(Date.now() + RESET_TOKEN_TTL_MIN * 60 * 1000);

    await this.prisma.$transaction(async (tx) => {
      await tx.passwordResetToken.updateMany({
        where: { userId, usedAt: null },
        data: { usedAt: new Date() },
      });
      await tx.passwordResetToken.create({
        data: { userId, tokenHash, expiresAt, requestIp },
      });
    });

    await this.mail.sendPasswordResetEmail(email, raw);
    const origin = this.config.get<string>('app.webOrigin') ?? 'http://localhost:5173';
    return {
      token: raw,
      resetLink: `${origin}/reset-password?token=${encodeURIComponent(raw)}`,
    };
  }

  async resetPassword(rawToken: string, newPassword: string, ctx: AuthRequestContext = {}) {
    return this.withMinDuration(MIN_AUTH_RESPONSE_MS, async () => {
      const tokenHash = createHash('sha256').update(rawToken).digest('hex');
      const now = new Date();
      const passwordHash = await bcrypt.hash(newPassword, 10);

      try {
        const result = await this.prisma.$transaction(
          async (tx) => {
            const rec = await tx.passwordResetToken.findUnique({
              where: { tokenHash },
              select: { id: true, userId: true, usedAt: true, expiresAt: true },
            });
            if (!rec || rec.usedAt || rec.expiresAt < now) {
              return null;
            }

            const consumed = await tx.passwordResetToken.updateMany({
              where: {
                id: rec.id,
                usedAt: null,
                expiresAt: { gte: now },
              },
              data: { usedAt: now },
            });
            if (consumed.count !== 1) {
              return null;
            }

            await tx.user.update({
              where: { id: rec.userId },
              data: { passwordHash },
            });
            await tx.passwordResetToken.updateMany({
              where: { userId: rec.userId, usedAt: null },
              data: { usedAt: now },
            });

            return { userId: rec.userId };
          },
          { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
        );

        if (!result) {
          await this.audit.record({
            eventType: 'auth.reset-password',
            success: false,
            failureReason: 'invalid or expired token',
            ipAddress: ctx.ip,
            userAgent: ctx.ua,
          });
          return { ok: true };
        }

        await this.audit.record({
          userId: result.userId,
          eventType: 'auth.reset-password',
          success: true,
          ipAddress: ctx.ip,
          userAgent: ctx.ua,
        });

        return { ok: true };
      } catch (error) {
        await this.audit.record({
          eventType: 'auth.reset-password',
          success: false,
          failureReason: this.errorMessage(error),
          ipAddress: ctx.ip,
          userAgent: ctx.ua,
        });
        throw error;
      }
    });
  }

  async resendVerification(emailInput: string, ctx: AuthRequestContext = {}) {
    const email = this.normalizeEmail(emailInput);

    return this.withMinDuration(MIN_AUTH_RESPONSE_MS, async () => {
      try {
        const user = await this.prisma.user.findUnique({
          where: { email },
          select: { id: true, email: true, deletedAt: true, emailVerifiedAt: true },
        });

        if (user && !user.deletedAt && !user.emailVerifiedAt && user.email) {
          await this.issueEmailOtp(user.id, user.email);
        }

        await this.audit.record({
          userId: user?.id ?? null,
          email,
          eventType: 'auth.resend-verification',
          success: true,
          ipAddress: ctx.ip,
          userAgent: ctx.ua,
        });

        return { ok: true };
      } catch (error) {
        await this.audit.record({
          email,
          eventType: 'auth.resend-verification',
          success: false,
          failureReason: this.errorMessage(error),
          ipAddress: ctx.ip,
          userAgent: ctx.ua,
        });
        throw error;
      }
    });
  }

  async verifyEmailOtp(emailInput: string, codeInput: string, ctx: AuthRequestContext = {}) {
    const email = this.normalizeEmail(emailInput);
    const code = String(codeInput ?? '').trim();

    return this.withMinDuration(MIN_AUTH_RESPONSE_MS, async () => {
      try {
        if (!/^\d{6}$/.test(code)) {
          throw new BadRequestException('invalid or expired code');
        }

        const user = await this.prisma.user.findUnique({
          where: { email },
          select: { id: true, email: true, deletedAt: true, emailVerifiedAt: true },
        });

        if (!user || user.deletedAt) {
          throw new BadRequestException('invalid or expired code');
        }

        if (user.emailVerifiedAt) {
          return {
            ok: true,
            email: user.email,
            ...await this.issueTokens(user.id, ctx),
          };
        }

        const failKey = `${OTP_FAIL_NAMESPACE}${user.id}`;
        const fails = Number((await this.redis.get(failKey)) ?? '0');
        if (fails >= OTP_MAX_ATTEMPTS) {
          throw new BadRequestException('too many attempts — request a new code');
        }

        const now = new Date();
        const codeHash = createHash('sha256').update(code).digest('hex');

        const result = await this.prisma.$transaction(
          async (tx) => {
            const rec = await tx.emailVerificationToken.findFirst({
              where: {
                userId: user.id,
                usedAt: null,
                expiresAt: { gte: now },
              },
              orderBy: { createdAt: 'desc' },
              select: { id: true, tokenHash: true },
            });
            if (!rec || !this.hashesEqual(rec.tokenHash, codeHash)) {
              return null;
            }

            const consumed = await tx.emailVerificationToken.updateMany({
              where: {
                id: rec.id,
                usedAt: null,
                expiresAt: { gte: now },
              },
              data: { usedAt: now },
            });
            if (consumed.count !== 1) {
              return null;
            }

            await tx.user.update({
              where: { id: user.id },
              data: { emailVerifiedAt: now },
            });
            await tx.onboardingSession.upsert({
              where: { userId: user.id },
              update: {
                entryPoint: 'email',
                currentStep: 'role',
                screensViewed: ['account', 'verify', 'role'],
                completedAt: null,
              },
              create: {
                userId: user.id,
                entryPoint: 'email',
                currentStep: 'role',
                screensViewed: ['account', 'verify', 'role'],
              },
            });
            await tx.emailVerificationToken.updateMany({
              where: { userId: user.id, usedAt: null },
              data: { usedAt: now },
            });

            return { userId: user.id, email: user.email };
          },
          { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
        );

        if (!result) {
          const nextFails = await this.redis.incrWithTtl(failKey, OTP_TTL_MIN * 60);
          await this.audit.record({
            userId: user.id,
            email,
            eventType: 'auth.verify-email-otp',
            success: false,
            failureReason: nextFails >= OTP_MAX_ATTEMPTS ? 'too many attempts' : 'invalid or expired code',
            ipAddress: ctx.ip,
            userAgent: ctx.ua,
          });
          if (nextFails >= OTP_MAX_ATTEMPTS) {
            throw new BadRequestException('too many attempts — request a new code');
          }
          throw new BadRequestException('invalid or expired code');
        }

        await this.redis.del(failKey);

        await this.audit.record({
          userId: result.userId,
          email: result.email,
          eventType: 'auth.verify-email-otp',
          success: true,
          ipAddress: ctx.ip,
          userAgent: ctx.ua,
        });

        return {
          ok: true,
          email: result.email,
          ...await this.issueTokens(result.userId, ctx),
        };
      } catch (error) {
        if (!(error instanceof BadRequestException)) {
          await this.audit.record({
            email,
            eventType: 'auth.verify-email-otp',
            success: false,
            failureReason: this.errorMessage(error),
            ipAddress: ctx.ip,
            userAgent: ctx.ua,
          });
        }
        throw error;
      }
    });
  }

  async verifyEmail(rawToken: string, ctx: AuthRequestContext = {}) {
    const tokenHash = createHash('sha256').update(rawToken).digest('hex');
    const now = new Date();

    try {
      const result = await this.prisma.$transaction(
        async (tx) => {
          const rec = await tx.emailVerificationToken.findUnique({
            where: { tokenHash },
            select: { id: true, userId: true, email: true, usedAt: true, expiresAt: true },
          });
          if (!rec || rec.usedAt || rec.expiresAt < now) {
            return null;
          }

          const consumed = await tx.emailVerificationToken.updateMany({
            where: {
              id: rec.id,
              usedAt: null,
              expiresAt: { gte: now },
            },
            data: { usedAt: now },
          });
          if (consumed.count !== 1) {
            return null;
          }

          await tx.user.update({
            where: { id: rec.userId },
            data: { emailVerifiedAt: now },
          });
          await tx.onboardingSession.upsert({
            where: { userId: rec.userId },
            update: {
              entryPoint: 'email',
              currentStep: 'role',
              screensViewed: ['account', 'verify', 'role'],
              completedAt: null,
            },
            create: {
              userId: rec.userId,
              entryPoint: 'email',
              currentStep: 'role',
              screensViewed: ['account', 'verify', 'role'],
            },
          });
          await tx.emailVerificationToken.updateMany({
            where: { userId: rec.userId, usedAt: null },
            data: { usedAt: now },
          });

          return { userId: rec.userId, email: rec.email };
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );

      if (!result) {
        await this.audit.record({
          eventType: 'auth.verify-email',
          success: false,
          failureReason: 'invalid or expired token',
          ipAddress: ctx.ip,
          userAgent: ctx.ua,
        });
        throw new BadRequestException('invalid or expired token');
      }

      await this.audit.record({
        userId: result.userId,
        email: result.email,
        eventType: 'auth.verify-email',
        success: true,
        ipAddress: ctx.ip,
        userAgent: ctx.ua,
      });

      return {
        ok: true,
        email: result.email,
        ...await this.issueTokens(result.userId, ctx),
      };
    } catch (error) {
      if (!(error instanceof BadRequestException)) {
        await this.audit.record({
          eventType: 'auth.verify-email',
          success: false,
          failureReason: this.errorMessage(error),
          ipAddress: ctx.ip,
          userAgent: ctx.ua,
        });
      }
      throw error;
    }
  }

  private async issueEmailOtp(userId: string, email: string) {
    const raw = String(randomInt(0, 1_000_000)).padStart(6, '0');
    const tokenHash = createHash('sha256').update(raw).digest('hex');
    const expiresAt = new Date(Date.now() + OTP_TTL_MIN * 60 * 1000);

    await this.prisma.$transaction(async (tx) => {
      await tx.emailVerificationToken.updateMany({
        where: { userId, usedAt: null },
        data: { usedAt: new Date() },
      });
      await tx.emailVerificationToken.create({
        data: { userId, email, tokenHash, expiresAt },
      });
    });

    await this.redis.del(`${OTP_FAIL_NAMESPACE}${userId}`);
    await this.mail.sendEmailOtp(email, raw, OTP_TTL_MIN);
  }

  /** Legacy long-token issuer kept for POST /auth/verify-email link flow. */
  private async issueVerificationToken(userId: string, email: string) {
    const raw = randomBytes(32).toString('hex');
    const tokenHash = createHash('sha256').update(raw).digest('hex');
    const expiresAt = new Date(Date.now() + VERIFY_TOKEN_TTL_HOURS * 3600 * 1000);

    await this.prisma.$transaction(async (tx) => {
      await tx.emailVerificationToken.updateMany({
        where: { userId, usedAt: null },
        data: { usedAt: new Date() },
      });
      await tx.emailVerificationToken.create({
        data: { userId, email, tokenHash, expiresAt },
      });
    });

    await this.mail.sendEmailVerification(email, raw);
  }

  private resolveIdentifier(dto: { email?: string; phone?: string }): ResolvedIdentifier {
    if (dto.phone) {
      throw new BadRequestException('phone auth is disabled');
    }
    if (dto.email) {
      const email = this.normalizeEmail(dto.email);
      if (!email) throw new BadRequestException('email required');
      return { channel: 'email', email, key: `email:${email}` };
    }
    throw new BadRequestException('email required');
  }

  private async findUserByIdentifier(identifier: ResolvedIdentifier) {
    if (identifier.channel === 'phone' && identifier.phone) {
      return this.users.findByPhone(identifier.phone);
    }
    if (identifier.email) {
      return this.users.findByEmail(identifier.email);
    }
    return null;
  }

  private isIdentifierVerified(
    user: { emailVerifiedAt: Date | null; phoneVerifiedAt?: Date | null },
    channel: AuthChannel,
  ) {
    if (channel === 'phone') return Boolean(user.phoneVerifiedAt);
    return Boolean(user.emailVerifiedAt);
  }

  private async issueChannelOtp(redisKey: string, identifier: ResolvedIdentifier) {
    const raw = String(randomInt(0, 1_000_000)).padStart(6, '0');
    const tokenHash = createHash('sha256').update(raw).digest('hex');
    await this.redis.set(redisKey, tokenHash, OTP_TTL_MIN * 60);
    await this.redis.del(`${OTP_FAIL_NAMESPACE}${identifier.key}`);
    if (identifier.channel === 'phone' && identifier.phone) {
      await this.sms.sendOtp(identifier.phone, raw, OTP_TTL_MIN);
      return;
    }
    if (identifier.email) {
      await this.mail.sendEmailOtp(identifier.email, raw, OTP_TTL_MIN);
    }
  }

  private async assertChannelOtp(redisKey: string, codeInput: string, failKey: string) {
    const code = String(codeInput ?? '').trim();
    if (!/^\d{6}$/.test(code)) {
      throw new BadRequestException('invalid or expired code');
    }
    const failNs = `${OTP_FAIL_NAMESPACE}${failKey}`;
    const fails = Number((await this.redis.get(failNs)) ?? '0');
    if (fails >= OTP_MAX_ATTEMPTS) {
      throw new BadRequestException('too many attempts — request a new code');
    }
    const stored = await this.redis.get(redisKey);
    const codeHash = createHash('sha256').update(code).digest('hex');
    if (!stored || !this.hashesEqual(stored, codeHash)) {
      const nextFails = await this.redis.incrWithTtl(failNs, OTP_TTL_MIN * 60);
      if (nextFails >= OTP_MAX_ATTEMPTS) {
        throw new BadRequestException('too many attempts — request a new code');
      }
      throw new BadRequestException('invalid or expired code');
    }
    await this.redis.del(redisKey);
    await this.redis.del(failNs);
  }

  private hashesEqual(a: string, b: string): boolean {
    const left = Buffer.from(a);
    const right = Buffer.from(b);
    if (left.length !== right.length) return false;
    return timingSafeEqual(left, right);
  }

  private async issueTokens(userId: string, ctx: AuthRequestContext = {}): Promise<IssuedTokens> {
    const jti = randomUUID();
    const accessSecret = this.config.getOrThrow<string>('jwt.accessSecret');
    const refreshSecret = this.config.getOrThrow<string>('jwt.refreshSecret');
    const accessTtl = this.config.getOrThrow<string>('jwt.accessTtl') as StringValue;
    const refreshTtl = this.config.getOrThrow<string>('jwt.refreshTtl') as StringValue;

    const accessToken = this.jwt.sign(
      { sub: userId },
      {
        secret: accessSecret,
        expiresIn: accessTtl,
      },
    );
    const refreshToken = this.jwt.sign(
      { sub: userId, type: 'refresh', jti },
      {
        secret: refreshSecret,
        expiresIn: refreshTtl,
      },
    );
    const refreshPayload = this.jwt.decode(refreshToken) as { exp?: number } | null;
    const refreshTtlSeconds = Math.max(
      60,
      (refreshPayload?.exp ?? Math.floor(Date.now() / 1000) + 60) - Math.floor(Date.now() / 1000),
    );
    await this.redis.set(
      `${REFRESH_FINGERPRINT_NAMESPACE}${jti}`,
      this.refreshTokenFingerprint(ctx),
      refreshTtlSeconds,
    ).catch(() => undefined);

    return { accessToken, refreshToken };
  }

  private refreshTokenFingerprint(ctx: AuthRequestContext) {
    // Prefer stable device id when present so login (Node prefetch) and refresh (k6/SPA)
    // can share a session across different User-Agent strings.
    const deviceId = ctx.deviceId?.trim() ?? '';
    const material = deviceId
      ? `device:${deviceId}`
      : `ua:${ctx.ua?.trim().toLowerCase() ?? ''}`;
    return createHash('sha256').update(material).digest('hex');
  }

  private googleProfileName(payload: any, email: string) {
    const candidates = [
      payload?.name,
      [payload?.given_name, payload?.family_name].filter(Boolean).join(' '),
      payload?.given_name,
      email.split('@')[0],
    ];
    const picked = candidates.find((value) => typeof value === 'string' && value.trim());
    return (picked as string | undefined)?.trim() || 'Learner';
  }

  private shouldSyncGoogleName(
    currentName: string | null | undefined,
    googleName: string,
    email: string,
    completedAt: Date | null,
  ) {
    const normalizedCurrent = currentName?.trim().toLowerCase() ?? '';
    const normalizedGoogle = googleName.trim().toLowerCase();
    if (!normalizedGoogle || normalizedCurrent === normalizedGoogle) {
      return false;
    }
    if (!normalizedCurrent) {
      return true;
    }

    const emailPrefix = email.split('@')[0]?.replace(/[._-]+/g, ' ').trim().toLowerCase() ?? '';
    const sampleNames = new Set(['aarav', 'aarav sharma', 'student', 'learner', 'user']);
    if (normalizedCurrent === emailPrefix || sampleNames.has(normalizedCurrent)) {
      return true;
    }
    return !completedAt && normalizedCurrent.length <= 2;
  }

  private allowDevRefreshRecovery() {
    return process.env.NODE_ENV !== 'production' && process.env.REDIS_MOCK === 'true';
  }

  private normalizeEmail(email: string) {
    return email.trim().toLowerCase();
  }

  private normalizeTenantJoinToken(value: string) {
    return value.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  }

  private errorMessage(error: unknown) {
    if (error instanceof Error) return error.message;
    return String(error);
  }

  private async withMinDuration<T>(minMs: number, fn: () => Promise<T>) {
    const startedAt = Date.now();
    try {
      return await fn();
    } finally {
      const remaining = minMs - (Date.now() - startedAt);
      if (remaining > 0) {
        await new Promise((resolve) => setTimeout(resolve, remaining));
      }
    }
  }
}
