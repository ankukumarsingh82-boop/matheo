import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service';
import { UserRole } from '@prisma/client';

export type PrincipalContext = {
  id: string;
  tenantId: string;
};

@Injectable()
export class PrincipalGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest();
    const userId = req.user?.id as string | undefined;
    if (!userId) throw new ForbiddenException('principal: not authenticated');

    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, role: true, tenantId: true, deletedAt: true },
    });
    if (!user || user.deletedAt) throw new ForbiddenException('principal: user not found');
    if (user.role !== UserRole.PRINCIPAL || !user.tenantId) {
      throw new ForbiddenException('principal: school administrator role required');
    }

    req.principal = { id: user.id, tenantId: user.tenantId } satisfies PrincipalContext;
    return true;
  }
}
