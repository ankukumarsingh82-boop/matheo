import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import type { PrincipalContext } from '../../modules/principal/guards/principal.guard';

export const CurrentPrincipal = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): PrincipalContext => {
    const req = ctx.switchToHttp().getRequest();
    return req.principal;
  },
);
