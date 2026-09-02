import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { UserRole } from '@prisma/client';
import { AdminReviewService } from './admin-review.service';

describe('AdminReviewService.impersonate', () => {
  const prisma = {
    user: { findUnique: jest.fn() },
    teacherClass: { findMany: jest.fn() },
  };
  const jwt = { sign: jest.fn() };
  const config = { get: jest.fn() };
  let service: AdminReviewService;

  beforeEach(() => {
    jest.clearAllMocks();
    config.get.mockReturnValue('');
    service = new AdminReviewService(
      prisma as never,
      {} as never,
      {} as never,
      jwt as unknown as JwtService,
      config as unknown as ConfigService,
    );
  });

  it('issues a teacher token with the admin as actor', async () => {
    prisma.user.findUnique.mockResolvedValue({
      id: 'teacher-1',
      name: 'Asha',
      email: 'asha@school.edu',
      role: UserRole.TEACHER,
      deletedAt: null,
    });
    jwt.sign.mockReturnValue('impersonation-token');

    await expect(service.impersonate('admin-1', 'teacher-1')).resolves.toEqual({
      accessToken: 'impersonation-token',
      teacher: { id: 'teacher-1', name: 'Asha', email: 'asha@school.edu' },
    });
    expect(jwt.sign).toHaveBeenCalledWith(
      { sub: 'teacher-1', act: 'admin-1' },
      { expiresIn: '60m' },
    );
  });

  it('rejects impersonating yourself', async () => {
    await expect(service.impersonate('teacher-1', 'teacher-1')).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.user.findUnique).not.toHaveBeenCalled();
  });

  it('rejects non-teachers', async () => {
    prisma.user.findUnique.mockResolvedValue({
      id: 'student-1',
      name: 'Dev',
      email: 'dev@school.edu',
      role: UserRole.STUDENT,
      deletedAt: null,
    });
    await expect(service.impersonate('admin-1', 'student-1')).rejects.toBeInstanceOf(NotFoundException);
  });
});
