import { JwtService } from '@nestjs/jwt';
import { UserRole } from '@prisma/client';
import { parseKeepClassesQuery } from './dto/principal.dto';
import { PrincipalService } from './principal.service';

describe('parseKeepClassesQuery', () => {
  it('defaults to keeping classes at the school', () => {
    expect(parseKeepClassesQuery(undefined)).toBe(true);
    expect(parseKeepClassesQuery('')).toBe(true);
    expect(parseKeepClassesQuery('true')).toBe(true);
  });

  it('treats false/0/no as teacher takes the classes', () => {
    expect(parseKeepClassesQuery('false')).toBe(false);
    expect(parseKeepClassesQuery('0')).toBe(false);
    expect(parseKeepClassesQuery('NO')).toBe(false);
  });
});

describe('PrincipalService.removeTeacher', () => {
  const principal = { id: 'prin-1', tenantId: 'school-1' };
  const teacherRow = {
    id: 'teacher-1',
    name: 'Rupali',
    email: 'rupali@gmail.com',
    role: UserRole.TEACHER,
    tenantId: 'school-1',
    deletedAt: null,
  };

  const tx = {
    user: { update: jest.fn() },
    teacherClass: { updateMany: jest.fn(), findMany: jest.fn() },
    classAssignment: { updateMany: jest.fn() },
    worksheetDraft: { updateMany: jest.fn() },
    lessonPlanDraft: { updateMany: jest.fn() },
    classKnowledgeItem: { updateMany: jest.fn() },
    principalActionLog: { create: jest.fn() },
  };

  const prisma = {
    user: { findUnique: jest.fn() },
    teacherClass: { count: jest.fn() },
    $transaction: jest.fn(async (fn: (client: typeof tx) => Promise<unknown>) => fn(tx)),
  };

  let service: PrincipalService;

  beforeEach(() => {
    jest.clearAllMocks();
    prisma.user.findUnique.mockResolvedValue(teacherRow);
    service = new PrincipalService(prisma as never, {} as JwtService);
  });

  it('keeps classes at the school and unassigns the teacher', async () => {
    prisma.teacherClass.count.mockResolvedValue(2);

    await expect(service.removeTeacher(principal, 'teacher-1', true)).resolves.toEqual({ ok: true });

    expect(tx.user.update).toHaveBeenCalledWith({
      where: { id: 'teacher-1' },
      data: { tenantId: null },
    });
    expect(tx.teacherClass.updateMany).toHaveBeenCalledWith({
      where: { tenantId: 'school-1', teacherId: 'teacher-1' },
      data: { teacherId: null },
    });
    expect(tx.teacherClass.findMany).not.toHaveBeenCalled();
    expect(tx.principalActionLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        metadata: { classDisposition: 'keep', classCount: 2 },
      }),
    });
  });

  it('lets the teacher take classes and students, clearing school tenant on class rows', async () => {
    prisma.teacherClass.count.mockResolvedValue(2);
    tx.teacherClass.findMany.mockResolvedValue([{ id: 'c1' }, { id: 'c2' }]);

    await expect(service.removeTeacher(principal, 'teacher-1', false)).resolves.toEqual({ ok: true });

    expect(tx.teacherClass.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ['c1', 'c2'] } },
      data: { tenantId: null },
    });
    const classScope = { classId: { in: ['c1', 'c2'] } };
    expect(tx.classAssignment.updateMany).toHaveBeenCalledWith({
      where: classScope,
      data: { tenantId: null },
    });
    expect(tx.worksheetDraft.updateMany).toHaveBeenCalledWith({
      where: classScope,
      data: { tenantId: null },
    });
    expect(tx.lessonPlanDraft.updateMany).toHaveBeenCalledWith({
      where: classScope,
      data: { tenantId: null },
    });
    expect(tx.classKnowledgeItem.updateMany).toHaveBeenCalledWith({
      where: classScope,
      data: { tenantId: null },
    });
    expect(tx.principalActionLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        metadata: { classDisposition: 'take', classCount: 2 },
      }),
    });
  });

  it('skips class updates when the teacher has no classes', async () => {
    prisma.teacherClass.count.mockResolvedValue(0);

    await expect(service.removeTeacher(principal, 'teacher-1', false)).resolves.toEqual({ ok: true });

    expect(tx.teacherClass.updateMany).not.toHaveBeenCalled();
    expect(tx.classAssignment.updateMany).not.toHaveBeenCalled();
  });
});
