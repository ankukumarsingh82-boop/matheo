import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';

function requestPath(req: { originalUrl?: string; url?: string; path?: string }): string {
  const raw = req.originalUrl || req.url || req.path || '';
  return String(raw).split('?')[0];
}

function decodeActClaim(token: string): string | null {
  try {
    const parts = token.split('.');
    if (parts.length < 2) return null;
    const padded = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const json = Buffer.from(padded, 'base64').toString('utf8');
    const payload = JSON.parse(json) as { act?: unknown };
    return typeof payload.act === 'string' && payload.act ? payload.act : null;
  } catch {
    return null;
  }
}

function impersonatorIdFrom(req: {
  user?: { impersonatorId?: string };
  headers?: Record<string, string | string[] | undefined>;
}): string | null {
  if (req.user?.impersonatorId) return req.user.impersonatorId;
  const header = req.headers?.authorization;
  const value = Array.isArray(header) ? header[0] : header;
  if (!value?.startsWith('Bearer ')) return null;
  return decodeActClaim(value.slice(7));
}

function isBlockedWhileImpersonating(method: string, path: string): boolean {
  const stripped = path.replace(/^\/api\/v1(?=\/|$)/, '') || path;
  if (stripped === '/auth' || stripped.startsWith('/auth/')) return true;
  if (stripped === '/users/me/export') return true;
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return false;
  return stripped === '/users/me' || stripped.startsWith('/users/me/');
}

@Injectable()
export class ImpersonationBlockGuard implements CanActivate {
  canActivate(ctx: ExecutionContext): boolean {
    const req = ctx.switchToHttp().getRequest();
    const impersonatorId = impersonatorIdFrom(req);
    if (!impersonatorId) return true;
    const method = String(req.method || 'GET').toUpperCase();
    const path = requestPath(req);
    if (isBlockedWhileImpersonating(method, path)) {
      throw new ForbiddenException('not allowed while impersonating');
    }
    return true;
  }
}
