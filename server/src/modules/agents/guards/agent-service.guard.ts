import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, timingSafeEqual } from 'crypto';
import { Request } from 'express';

/**
 * Service-to-service bearer auth for agent tools (v1).
 * Never expose AGENT_SERVICE_TOKEN to browsers or mobile clients.
 */
@Injectable()
export class AgentServiceGuard implements CanActivate {
  constructor(private readonly config: ConfigService) {}

  canActivate(context: ExecutionContext): boolean {
    const tokens = this.getAllowedTokens();
    if (tokens.length === 0) {
      throw new UnauthorizedException(
        'AGENT_SERVICE_TOKEN (or DEEPTUTOR_SERVICE_TOKEN) not configured',
      );
    }

    const req = context.switchToHttp().getRequest<Request>();
    const header = req.headers.authorization ?? '';
    const match = /^Bearer\s+(.+?)\s*$/i.exec(header);
    if (!match || !this.matchesAllowedToken(match[1].trim(), tokens)) {
      throw new UnauthorizedException('Invalid or missing service token');
    }
    return true;
  }

  private getAllowedTokens(): string[] {
    const configuredTokens = this.config.get<string[]>('agents.serviceTokens') ?? [];
    const tokens =
      configuredTokens.length > 0
        ? configuredTokens
        : [this.config.get<string>('agents.serviceToken') ?? ''];

    return tokens.map((token) => token.trim()).filter(Boolean);
  }

  private matchesAllowedToken(presentedToken: string, allowedTokens: string[]): boolean {
    if (!presentedToken) return false;

    const presentedDigest = this.sha256(presentedToken);
    let matched = 0;

    for (const allowedToken of allowedTokens) {
      const allowedDigest = this.sha256(allowedToken);
      matched |= timingSafeEqual(presentedDigest, allowedDigest) ? 1 : 0;
    }

    return matched === 1;
  }

  private sha256(value: string): Buffer {
    return createHash('sha256').update(value, 'utf8').digest();
  }
}
