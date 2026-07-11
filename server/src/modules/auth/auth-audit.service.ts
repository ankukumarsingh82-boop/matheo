import { Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { RedisService } from '../../infrastructure/redis/redis.service';

type AuthAuditRecord = {
  userId?: string | null;
  email?: string | null;
  eventType: string;
  success: boolean;
  failureReason?: string | null;
  ipAddress?: string | null;
  userAgent?: string | null;
  metadata?: Record<string, unknown> | null;
};

@Injectable()
export class AuthAuditService {
  private readonly logger = new Logger(AuthAuditService.name);
  private static readonly FAILURE_WINDOW_SEC = 60 * 60;
  private static readonly FAILURE_ALERT_THRESHOLD = 5;

  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
  ) {}

  async record(input: AuthAuditRecord) {
    try {
      await this.prisma.authAuditLog.create({
        data: {
          userId: input.userId ?? null,
          email: this.normalizeEmail(input.email),
          eventType: input.eventType.slice(0, 100),
          success: input.success,
          failureReason: input.failureReason?.slice(0, 500) ?? null,
          ipAddress: input.ipAddress?.slice(0, 100) ?? null,
          userAgent: input.userAgent?.slice(0, 1000) ?? null,
          metadata: this.sanitizeMetadata(input.metadata),
        },
      });
    } catch (error) {
      this.logger.error(`auth audit write failed: ${(error as Error).message}`);
    }

    if (!input.success && input.ipAddress) {
      try {
        const key = `auth:audit:fail:${input.eventType}:${input.ipAddress}`;
        const count = await this.redis.incrWithTtl(key, AuthAuditService.FAILURE_WINDOW_SEC);
        if (count === AuthAuditService.FAILURE_ALERT_THRESHOLD) {
          // Log once when crossing the threshold — not on every subsequent failure
          // (credential stuffing would otherwise flood Log Analytics).
          this.logger.warn(
            `auth failures threshold reached event=${input.eventType} ip=${input.ipAddress} count=${count}`,
          );
        }
      } catch (error) {
        this.logger.error(`auth audit threshold update failed: ${(error as Error).message}`);
      }
    }
  }

  private normalizeEmail(email?: string | null) {
    if (!email) return null;
    return email.trim().toLowerCase().slice(0, 320);
  }

  private sanitizeMetadata(metadata?: Record<string, unknown> | null) {
    if (!metadata || Object.keys(metadata).length === 0) {
      return undefined;
    }
    return this.sanitizeValue(metadata) as Prisma.InputJsonValue;
  }

  private sanitizeValue(value: unknown, depth = 0): Prisma.InputJsonValue | null {
    if (value == null) return null;
    if (depth >= 4) return String(value).slice(0, 200);
    if (typeof value === 'string') return value.slice(0, 500);
    if (typeof value === 'number' || typeof value === 'boolean') return value;
    if (Array.isArray(value)) {
      return value.slice(0, 20).map((item) => this.sanitizeValue(item, depth + 1));
    }
    if (typeof value === 'object') {
      const out: Record<string, Prisma.InputJsonValue | null> = {};
      for (const key of Object.keys(value as Record<string, unknown>).slice(0, 20)) {
        out[key] = this.isSensitiveKey(key)
          ? '[REDACTED]'
          : this.sanitizeValue((value as Record<string, unknown>)[key], depth + 1);
      }
      return out;
    }
    return String(value).slice(0, 200);
  }

  private isSensitiveKey(key: string) {
    const normalized = key.toLowerCase();
    return ['password', 'token', 'secret', 'passwordhash'].some((part) =>
      normalized.includes(part),
    );
  }
}
