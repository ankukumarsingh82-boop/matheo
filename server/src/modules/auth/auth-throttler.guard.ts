import { Injectable } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';

export function clientIp(req: {
  ip?: string;
  ips?: string[];
  headers?: Record<string, unknown>;
}): string {
  if (Array.isArray(req.ips) && req.ips[0]) return String(req.ips[0]);
  const forwarded = req.headers?.['x-forwarded-for'];
  const fromHeader = Array.isArray(forwarded) ? forwarded[0] : forwarded;
  const raw = req.ip ?? fromHeader ?? 'unknown';
  return String(raw).split(',')[0].trim() || 'unknown';
}

export function isLoginPath(url: string): boolean {
  const path = String(url || '').split('?')[0];
  return /(^|\/)auth\/login\/?$/.test(path);
}

/** Login: IP + email so a school NAT is not one 5/min bucket. Other auth routes: IP. */
export function authThrottleTracker(req: {
  ip?: string;
  ips?: string[];
  headers?: Record<string, unknown>;
  body?: { email?: unknown; phone?: unknown };
  originalUrl?: string;
  url?: string;
  path?: string;
}): string {
  const ip = clientIp(req);
  const path = String(req.originalUrl ?? req.url ?? req.path ?? '');
  if (isLoginPath(path)) {
    const email = String(req.body?.email ?? '').trim().toLowerCase();
    const phone = String(req.body?.phone ?? '').replace(/\D/g, '');
    return `login:${ip}|${email || phone}`;
  }
  return ip;
}

@Injectable()
export class AuthThrottlerGuard extends ThrottlerGuard {
  protected async getTracker(req: Record<string, any>): Promise<string> {
    return authThrottleTracker(req);
  }
}
