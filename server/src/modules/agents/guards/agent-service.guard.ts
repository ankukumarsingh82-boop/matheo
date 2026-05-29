import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Request } from 'express';

/**
 * Service-to-service bearer auth for agent tools (v1).
 * Never expose AGENT_SERVICE_TOKEN to browsers or mobile clients.
 */
@Injectable()
export class AgentServiceGuard implements CanActivate {
  constructor(private readonly config: ConfigService) {}

  canActivate(context: ExecutionContext): boolean {
    const token = this.config.get<string>('agents.serviceToken');
    if (!token) {
      throw new UnauthorizedException(
        'AGENT_SERVICE_TOKEN (or DEEPTUTOR_SERVICE_TOKEN) not configured',
      );
    }

    const req = context.switchToHttp().getRequest<Request>();
    const header = req.headers.authorization ?? '';
    const match = /^Bearer\s+(.+)$/i.exec(header);
    if (!match || match[1] !== token) {
      throw new UnauthorizedException('Invalid or missing service token');
    }
    return true;
  }
}
