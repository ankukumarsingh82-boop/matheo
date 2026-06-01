import { ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AgentServiceGuard } from './agent-service.guard';

describe('AgentServiceGuard', () => {
  const makeGuard = (tokens: string[]) => {
    const config = {
      get: jest.fn((key: string) => {
        if (key === 'agents.serviceTokens') return tokens;
        if (key === 'agents.serviceToken') return tokens[0] ?? '';
        return undefined;
      }),
    } as unknown as ConfigService;

    return new AgentServiceGuard(config);
  };

  const contextWithBearer = (token: string | null): ExecutionContext =>
    ({
      switchToHttp: () => ({
        getRequest: () => ({
          headers: token ? { authorization: `Bearer ${token}` } : {},
        }),
      }),
    }) as ExecutionContext;

  it('accepts any configured service token', () => {
    const guard = makeGuard(['agent-token', 'deeptutor-token']);

    expect(guard.canActivate(contextWithBearer('agent-token'))).toBe(true);
    expect(guard.canActivate(contextWithBearer('deeptutor-token'))).toBe(true);
  });

  it('rejects missing or invalid bearer tokens', () => {
    const guard = makeGuard(['agent-token', 'deeptutor-token']);

    expect(() => guard.canActivate(contextWithBearer(null))).toThrow(UnauthorizedException);
    expect(() => guard.canActivate(contextWithBearer('agent-token-extra'))).toThrow(
      UnauthorizedException,
    );
  });

  it('rejects requests when no service token is configured', () => {
    const guard = makeGuard([]);

    expect(() => guard.canActivate(contextWithBearer('agent-token'))).toThrow(
      UnauthorizedException,
    );
  });
});
