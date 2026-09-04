import { Body, Controller, Get, Ip, Post, Req, UseGuards } from '@nestjs/common';
import { SkipThrottle, Throttle } from '@nestjs/throttler';
import { AuthService } from './auth.service';
import { AuthThrottlerGuard } from './auth-throttler.guard';
import { LoginDto } from './dto/login.dto';
import { RegisterDto } from './dto/register.dto';
import { GoogleSignInDto } from './dto/google-signin.dto';
import { ForgotPasswordDto } from './dto/forgot-password.dto';
import { ResetPasswordDto } from './dto/reset-password.dto';
import { VerifyEmailDto } from './dto/verify-email.dto';
import { VerifyEmailOtpDto } from './dto/verify-email-otp.dto';
import { ResendVerificationDto } from './dto/resend-verification.dto';
import {
  AuthIdentifierDto,
  AuthIdentifierOtpDto,
  FinishSignupDto,
  ResetPasswordOtpDto,
} from './dto/auth-identifier.dto';
import { Public } from '../../common/decorators/public.decorator';

@UseGuards(AuthThrottlerGuard)
@Controller('auth')
export class AuthController {
  constructor(private readonly service: AuthService) {}

  // Public client-id lookup — skip all named throttlers so a school NAT cannot 429 Sign-in.
  @SkipThrottle({ default: true, auth: true })
  @Public() @Get('google/config')
  googleConfig() {
    return { clientId: this.service.getGoogleClientId() };
  }

  // 가입: 분당 5회/IP — 신규 botspam 방지.
  @Throttle({ auth: { ttl: 60_000, limit: 5 } })
  @Public() @Post('register')
  register(@Body() dto: RegisterDto, @Req() req: any) {
    const ip = (req?.ip ?? req?.headers?.['x-forwarded-for'] ?? null) as string | null;
    const ua = (req?.headers?.['user-agent'] ?? null) as string | null;
    return this.service.register(dto, { ip: ip ?? undefined, ua: ua ?? undefined });
  }

  // Login: 5/min per IP+email (stuffing). No tight per-IP cap — a school NAT spike must not 429.
  @SkipThrottle({ default: true })
  @Throttle({ auth: { ttl: 60_000, limit: 5 } })
  @Public() @Post('login')
  login(@Body() dto: LoginDto, @Req() req: any) {
    return this.service.login(dto, requestContext(req));
  }

  @Throttle({ auth: { ttl: 60_000, limit: 5 } })
  @Public() @Post('request-signup-otp')
  requestSignupOtp(@Body() dto: AuthIdentifierDto, @Req() req: any) {
    return this.service.requestSignupOtp(dto, requestContext(req));
  }

  @Throttle({ auth: { ttl: 60_000, limit: 10 } })
  @Public() @Post('verify-signup-otp')
  verifySignupOtp(@Body() dto: AuthIdentifierOtpDto, @Req() req: any) {
    return this.service.verifySignupOtp(dto, requestContext(req));
  }

  @Throttle({ auth: { ttl: 60_000, limit: 5 } })
  @Public() @Post('finish-signup')
  finishSignup(@Body() dto: FinishSignupDto, @Req() req: any) {
    return this.service.finishSignup(dto, requestContext(req));
  }

  @Throttle({ auth: { ttl: 60_000, limit: 5 } })
  @Public() @Post('request-login-otp')
  requestLoginOtp(@Body() dto: AuthIdentifierDto, @Req() req: any) {
    return this.service.requestLoginOtp(dto, requestContext(req));
  }

  @Throttle({ auth: { ttl: 60_000, limit: 10 } })
  @Public() @Post('verify-login-otp')
  verifyLoginOtp(@Body() dto: AuthIdentifierOtpDto, @Req() req: any) {
    return this.service.verifyLoginOtp(dto, requestContext(req));
  }

  @Throttle({ auth: { ttl: 60_000, limit: 5 } })
  @Public() @Post('reset-password-otp')
  resetPasswordOtp(@Body() dto: ResetPasswordOtpDto, @Req() req: any) {
    return this.service.resetPasswordWithOtp(dto, requestContext(req));
  }

  @Throttle({ auth: { ttl: 60_000, limit: 10 } })
  @Public() @Post('google/id-token')
  googleIdToken(@Body() dto: GoogleSignInDto, @Req() req: any) {
    return this.service.signInWithGoogle(dto.idToken, requestContext(req));
  }

  @Throttle({ auth: { ttl: 60_000, limit: 10 } })
  @Public() @Post('refresh')
  refresh(@Body('refreshToken') token: string, @Req() req: any) {
    return this.service.refresh(token, requestContext(req));
  }

  @Public()
  @Post('logout')
  logout(@Body('refreshToken') token: string, @Req() req: any) {
    return this.service.logout(token, requestContext(req));
  }

  // 비밀번호 재설정 요청 — 응답은 항상 200 (enumeration 방지).
  @Throttle({ auth: { ttl: 60_000, limit: 3 } })
  @Public() @Post('forgot-password')
  forgotPassword(@Body() dto: ForgotPasswordDto, @Ip() ip: string, @Req() req: any) {
    return this.service.forgotPassword(dto, ip, requestContext(req));
  }

  @Throttle({ auth: { ttl: 60_000, limit: 5 } })
  @Public() @Post('reset-password')
  resetPassword(@Body() dto: ResetPasswordDto, @Req() req: any) {
    return this.service.resetPassword(dto.token, dto.password, requestContext(req));
  }

  @Throttle({ auth: { ttl: 60_000, limit: 20 } })
  @Public() @Post('verify-email')
  verifyEmail(@Body() dto: VerifyEmailDto, @Req() req: any) {
    return this.service.verifyEmail(dto.token, requestContext(req));
  }

  @Throttle({ auth: { ttl: 60_000, limit: 10 } })
  @Public() @Post('verify-email-otp')
  verifyEmailOtp(@Body() dto: VerifyEmailOtpDto, @Req() req: any) {
    return this.service.verifyEmailOtp(dto.email, dto.code, requestContext(req));
  }

  @Throttle({ auth: { ttl: 60_000, limit: 3 } })
  @Public() @Post('resend-verification')
  resendVerification(@Body() dto: ResendVerificationDto, @Req() req: any) {
    return this.service.resendVerification(dto.email, requestContext(req));
  }
}

function requestContext(req: any) {
  const ip = (req?.ip ?? req?.headers?.['x-forwarded-for'] ?? null) as string | null;
  const ua = (req?.headers?.['user-agent'] ?? null) as string | null;
  const deviceIdHeader = req?.headers?.['x-device-id'];
  const deviceId =
    typeof deviceIdHeader === 'string'
      ? deviceIdHeader
      : Array.isArray(deviceIdHeader)
        ? deviceIdHeader[0]
        : null;
  return { ip: ip ?? undefined, ua: ua ?? undefined, deviceId: deviceId ?? undefined };
}
