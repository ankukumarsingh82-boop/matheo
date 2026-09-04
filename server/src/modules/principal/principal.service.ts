import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import type { StringValue } from 'ms';
import {
  AssignmentStatus,
  ClassEnrollmentStatus,
  PrincipalAction,
  UserRole,
} from '@prisma/client';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import type { PrincipalContext } from './guards/principal.guard';
import { AddPrincipalStudentDto } from './dto/principal.dto';
import {
  buildAssignmentRanking,
  isSubmittedStatus,
} from './assignment-stats';
import { isUniqueConstraintError, randomSchoolJoinToken } from '../../common/utils/school-join-token';

const ACTIVE_CLASS = { archivedAt: null as Date | null };

@Injectable()
export class PrincipalService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
  ) {}

  async overview(principal: PrincipalContext) {
    const tenant = await this.requireTenant(principal.tenantId);
    const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
    const classFilter = { tenantId: principal.tenantId, ...ACTIVE_CLASS };

    const [teacherCount, classCount, unassignedClassCount, assignmentsPublishedLast7Days, schoolClasses] =
      await Promise.all([
        this.prisma.user.count({
          where: { tenantId: principal.tenantId, role: UserRole.TEACHER, deletedAt: null },
        }),
        this.prisma.teacherClass.count({ where: classFilter }),
        this.prisma.teacherClass.count({ where: { ...classFilter, teacherId: null } }),
        this.prisma.classAssignment.count({
          where: {
            tenantId: principal.tenantId,
            publishedAt: { gte: sevenDaysAgo },
            status: { in: [AssignmentStatus.PUBLISHED, AssignmentStatus.CLOSED] },
          },
        }),
        this.prisma.teacherClass.findMany({
          where: classFilter,
          select: { id: true },
        }),
      ]);

    const classIds = schoolClasses.map((row) => row.id);
    const enrollments = classIds.length
      ? await this.prisma.classEnrollment.findMany({
          where: { classId: { in: classIds }, status: ClassEnrollmentStatus.ACTIVE },
          select: { studentId: true },
          distinct: ['studentId'],
        })
      : [];

    return {
      school: { id: tenant.id, name: tenant.name, code: tenant.code, joinToken: tenant.joinToken },
      teacherCount,
      studentCount: enrollments.length,
      classCount,
      unassignedClassCount,
      assignmentsPublishedLast7Days,
    };
  }

  async regenerateJoinToken(principal: PrincipalContext) {
    const tenant = await this.requireTenant(principal.tenantId);
    const maxAttempts = 8;

    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      const joinToken = randomSchoolJoinToken();
      if (joinToken === tenant.joinToken) continue;
      try {
        await this.prisma.$transaction(async (tx) => {
          await tx.tenant.update({
            where: { id: tenant.id },
            data: { joinToken },
          });
          await tx.principalActionLog.create({
            data: {
              principalId: principal.id,
              tenantId: principal.tenantId,
              action: PrincipalAction.JOIN_TOKEN_REGENERATE,
              metadata: { joinToken },
            },
          });
        });
        return { joinToken };
      } catch (error) {
        if (!isUniqueConstraintError(error) || attempt === maxAttempts - 1) {
          throw error;
        }
      }
    }

    throw new ConflictException('Could not allocate a unique teacher join code');
  }

  async listTeachers(principal: PrincipalContext) {
    const teachers = await this.prisma.user.findMany({
      where: { tenantId: principal.tenantId, role: UserRole.TEACHER, deletedAt: null },
      select: { id: true, name: true, email: true },
      orderBy: { name: 'asc' },
    });

    const [classCounts, publishedCounts] = await Promise.all([
      this.prisma.teacherClass.groupBy({
        by: ['teacherId'],
        where: { tenantId: principal.tenantId, archivedAt: null, teacherId: { not: null } },
        _count: { _all: true },
      }),
      this.prisma.classAssignment.groupBy({
        by: ['createdById'],
        where: {
          tenantId: principal.tenantId,
          status: { in: [AssignmentStatus.PUBLISHED, AssignmentStatus.CLOSED] },
        },
        _count: { _all: true },
      }),
    ]);

    const classCountByTeacher = new Map(
      classCounts.map((row) => [row.teacherId, row._count._all]),
    );
    const publishedByTeacher = new Map(
      publishedCounts.map((row) => [row.createdById, row._count._all]),
    );

    return teachers.map((teacher) => ({
      ...teacher,
      classCount: classCountByTeacher.get(teacher.id) ?? 0,
      publishedAssignmentCount: publishedByTeacher.get(teacher.id) ?? 0,
    }));
  }

  async removeTeacher(principal: PrincipalContext, teacherId: string, keepClasses = true) {
    await this.requireSchoolTeacher(principal.tenantId, teacherId);
    const classFilter = { tenantId: principal.tenantId, teacherId };
    const classCount = await this.prisma.teacherClass.count({ where: classFilter });

    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: teacherId },
        data: { tenantId: null },
      });

      if (classCount > 0) {
        if (keepClasses) {
          await tx.teacherClass.updateMany({
            where: classFilter,
            data: { teacherId: null },
          });
        } else {
          const classes = await tx.teacherClass.findMany({
            where: classFilter,
            select: { id: true },
          });
          const classIds = classes.map((row) => row.id);
          await tx.teacherClass.updateMany({
            where: { id: { in: classIds } },
            data: { tenantId: null },
          });
          if (classIds.length) {
            const classScope = { classId: { in: classIds } };
            await Promise.all([
              tx.classAssignment.updateMany({ where: classScope, data: { tenantId: null } }),
              tx.worksheetDraft.updateMany({ where: classScope, data: { tenantId: null } }),
              tx.lessonPlanDraft.updateMany({ where: classScope, data: { tenantId: null } }),
              tx.classKnowledgeItem.updateMany({ where: classScope, data: { tenantId: null } }),
            ]);
          }
        }
      }

      await tx.principalActionLog.create({
        data: {
          principalId: principal.id,
          tenantId: principal.tenantId,
          action: PrincipalAction.TEACHER_REMOVE,
          targetUserId: teacherId,
          metadata: {
            classDisposition: keepClasses ? 'keep' : 'take',
            classCount,
          },
        },
      });
    });
    return { ok: true };
  }

  async listClasses(principal: PrincipalContext) {
    const classes = await this.prisma.teacherClass.findMany({
      where: { tenantId: principal.tenantId, archivedAt: null },
      include: {
        teacher: { select: { id: true, name: true } },
        _count: {
          select: {
            enrollments: { where: { status: ClassEnrollmentStatus.ACTIVE } },
            assignments: {
              where: { status: { in: [AssignmentStatus.PUBLISHED, AssignmentStatus.CLOSED] } },
            },
          },
        },
      },
      orderBy: [{ teacherId: 'asc' }, { name: 'asc' }],
    });

    return classes.map((classRoom) => ({
      id: classRoom.id,
      name: classRoom.name,
      gradeLevel: classRoom.gradeLevel,
      section: classRoom.section,
      joinCode: classRoom.joinCode,
      teacher: classRoom.teacher,
      studentCount: classRoom._count.enrollments,
      publishedAssignmentCount: classRoom._count.assignments,
    }));
  }

  async assignClass(principal: PrincipalContext, classId: string, teacherId: string) {
    const classRoom = await this.requireSchoolClass(principal.tenantId, classId);
    await this.requireSchoolTeacher(principal.tenantId, teacherId);
    await this.prisma.$transaction(async (tx) => {
      await tx.teacherClass.update({
        where: { id: classId },
        data: { teacherId },
      });
      await tx.principalActionLog.create({
        data: {
          principalId: principal.id,
          tenantId: principal.tenantId,
          action: PrincipalAction.CLASS_ASSIGN,
          targetUserId: teacherId,
          targetClassId: classId,
          metadata: { previousTeacherId: classRoom.teacherId },
        },
      });
    });
    return this.getClassSummary(classId);
  }

  async unassignClass(principal: PrincipalContext, classId: string) {
    const classRoom = await this.requireSchoolClass(principal.tenantId, classId);
    await this.prisma.$transaction(async (tx) => {
      await tx.teacherClass.update({
        where: { id: classId },
        data: { teacherId: null },
      });
      await tx.principalActionLog.create({
        data: {
          principalId: principal.id,
          tenantId: principal.tenantId,
          action: PrincipalAction.CLASS_UNASSIGN,
          targetUserId: classRoom.teacherId,
          targetClassId: classId,
        },
      });
    });
    return this.getClassSummary(classId);
  }

  async listStudents(principal: PrincipalContext, search?: string) {
    const classRooms = await this.prisma.teacherClass.findMany({
      where: { tenantId: principal.tenantId, archivedAt: null },
      select: { id: true, name: true },
    });
    const classIds = classRooms.map((row) => row.id);
    if (!classIds.length) return [];

    const enrollments = await this.prisma.classEnrollment.findMany({
      where: {
        classId: { in: classIds },
        status: ClassEnrollmentStatus.ACTIVE,
        student: {
          deletedAt: null,
          ...(search?.trim()
            ? {
                OR: [
                  { name: { contains: search.trim(), mode: 'insensitive' as const } },
                  { email: { contains: search.trim(), mode: 'insensitive' as const } },
                ],
              }
            : {}),
        },
      },
      select: {
        classId: true,
        student: { select: { id: true, name: true, email: true } },
      },
      orderBy: { joinedAt: 'desc' },
    });

    const classNameById = new Map(classRooms.map((row) => [row.id, row.name]));
    const byStudent = new Map<
      string,
      { id: string; name: string; email: string | null; classes: Array<{ id: string; name: string }> }
    >();
    for (const row of enrollments) {
      const existing = byStudent.get(row.student.id);
      const classEntry = { id: row.classId, name: classNameById.get(row.classId) ?? row.classId };
      if (existing) {
        if (!existing.classes.some((item) => item.id === classEntry.id)) {
          existing.classes.push(classEntry);
        }
      } else {
        byStudent.set(row.student.id, {
          id: row.student.id,
          name: row.student.name,
          email: row.student.email,
          classes: [classEntry],
        });
      }
    }
    return [...byStudent.values()].sort((a, b) => a.name.localeCompare(b.name));
  }

  async addStudent(principal: PrincipalContext, dto: AddPrincipalStudentDto) {
    await this.requireSchoolClass(principal.tenantId, dto.classId);
    const email = dto.email.trim().toLowerCase();
    const student = await this.prisma.user.findFirst({
      where: { email, role: UserRole.STUDENT, deletedAt: null },
      select: { id: true, name: true, email: true },
    });
    if (!student) throw new NotFoundException('Student not found');

    await this.prisma.$transaction(async (tx) => {
      await tx.classEnrollment.upsert({
        where: { classId_studentId: { classId: dto.classId, studentId: student.id } },
        create: { classId: dto.classId, studentId: student.id, status: ClassEnrollmentStatus.ACTIVE },
        update: { status: ClassEnrollmentStatus.ACTIVE, archivedAt: null },
      });
      await tx.principalActionLog.create({
        data: {
          principalId: principal.id,
          tenantId: principal.tenantId,
          action: PrincipalAction.STUDENT_ADD,
          targetUserId: student.id,
          targetClassId: dto.classId,
        },
      });
    });
    return student;
  }

  async detachStudent(principal: PrincipalContext, studentId: string) {
    const student = await this.prisma.user.findUnique({
      where: { id: studentId },
      select: { id: true, tenantId: true, deletedAt: true },
    });
    if (!student || student.deletedAt) throw new NotFoundException('Student not found');

    const classIds = (
      await this.prisma.teacherClass.findMany({
        where: { tenantId: principal.tenantId },
        select: { id: true },
      })
    ).map((row) => row.id);
    if (!classIds.length) throw new ForbiddenException('Student is not in this school');

    const result = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.classEnrollment.updateMany({
        where: {
          studentId,
          classId: { in: classIds },
          status: ClassEnrollmentStatus.ACTIVE,
        },
        data: { status: ClassEnrollmentStatus.ARCHIVED, archivedAt: new Date() },
      });
      if (student.tenantId === principal.tenantId) {
        await tx.user.update({
          where: { id: studentId },
          data: { tenantId: null },
        });
      }
      await tx.principalActionLog.create({
        data: {
          principalId: principal.id,
          tenantId: principal.tenantId,
          action: PrincipalAction.STUDENT_DETACH,
          targetUserId: studentId,
          metadata: { archivedEnrollmentCount: updated.count },
        },
      });
      return updated.count;
    });

    if (result === 0) throw new NotFoundException('Student is not enrolled in this school');
    return { ok: true };
  }

  async impersonate(principal: PrincipalContext, teacherId: string) {
    const teacher = await this.requireSchoolTeacher(principal.tenantId, teacherId);
    await this.prisma.principalActionLog.create({
      data: {
        principalId: principal.id,
        tenantId: principal.tenantId,
        action: PrincipalAction.IMPERSONATE_START,
        targetUserId: teacher.id,
      },
    });
    const accessToken = this.jwt.sign(
      { sub: teacher.id, act: principal.id },
      { expiresIn: '60m' as StringValue },
    );
    return {
      accessToken,
      teacher: { id: teacher.id, name: teacher.name, email: teacher.email },
    };
  }

  async teacherActivity(principal: PrincipalContext, teacherId: string) {
    await this.requireSchoolTeacher(principal.tenantId, teacherId);
    const classes = await this.prisma.teacherClass.findMany({
      where: { tenantId: principal.tenantId, teacherId, archivedAt: null },
      select: {
        id: true,
        name: true,
        gradeLevel: true,
        section: true,
        assignments: {
          where: { status: { in: [AssignmentStatus.PUBLISHED, AssignmentStatus.CLOSED] } },
          orderBy: [{ publishedAt: 'desc' }, { createdAt: 'desc' }],
          select: {
            id: true,
            title: true,
            publishedAt: true,
            totalMarks: true,
            submissions: { select: { status: true } },
          },
        },
      },
      orderBy: { name: 'asc' },
    });

    return classes.map((classRoom) => ({
      id: classRoom.id,
      name: classRoom.name,
      gradeLevel: classRoom.gradeLevel,
      section: classRoom.section,
      assignments: classRoom.assignments.map((assignment) => ({
        id: assignment.id,
        title: assignment.title,
        publishedAt: assignment.publishedAt,
        totalMarks: assignment.totalMarks,
        submittedCount: assignment.submissions.filter((row) => isSubmittedStatus(row.status)).length,
        totalCount: assignment.submissions.length,
      })),
    }));
  }

  async classAssignments(principal: PrincipalContext, classId: string) {
    const classRoom = await this.requireSchoolClass(principal.tenantId, classId);
    const assignments = await this.prisma.classAssignment.findMany({
      where: {
        classId,
        status: { in: [AssignmentStatus.PUBLISHED, AssignmentStatus.CLOSED] },
      },
      orderBy: [{ publishedAt: 'desc' }, { createdAt: 'desc' }],
      select: {
        id: true,
        title: true,
        publishedAt: true,
        totalMarks: true,
        submissions: { select: { status: true } },
      },
    });
    return {
      classRoom: { id: classRoom.id, name: classRoom.name },
      assignments: assignments.map((assignment) => ({
        id: assignment.id,
        title: assignment.title,
        publishedAt: assignment.publishedAt,
        totalMarks: assignment.totalMarks,
        submittedCount: assignment.submissions.filter((row) => isSubmittedStatus(row.status)).length,
        totalCount: assignment.submissions.length,
      })),
    };
  }

  async assignmentStats(principal: PrincipalContext, assignmentId: string) {
    const assignment = await this.prisma.classAssignment.findUnique({
      where: { id: assignmentId },
      select: {
        id: true,
        title: true,
        totalMarks: true,
        classId: true,
        classRoom: { select: { tenantId: true, name: true } },
      },
    });
    if (!assignment || assignment.classRoom.tenantId !== principal.tenantId) {
      throw new NotFoundException('Assignment not found');
    }

    const [enrollments, submissions] = await Promise.all([
      this.prisma.classEnrollment.findMany({
        where: { classId: assignment.classId, status: ClassEnrollmentStatus.ACTIVE },
        select: { student: { select: { id: true, name: true } } },
        orderBy: { joinedAt: 'asc' },
      }),
      this.prisma.assignmentSubmission.findMany({
        where: { assignmentId },
        select: {
          studentId: true,
          status: true,
          marksScored: true,
          maxMarks: true,
        },
      }),
    ]);

    const ranking = buildAssignmentRanking({ enrollments, submissions });
    const graded = ranking.filter((row) => row.marksScored != null && row.pct != null);
    const rawScores = graded.map((row) => row.marksScored as number);
    const pcts = graded.map((row) => row.pct as number);
    const submittedCount = submissions.filter((row) => isSubmittedStatus(row.status)).length;
    const gradedCount = graded.length;
    const averageRaw = rawScores.length ? rawScores.reduce((sum, value) => sum + value, 0) / rawScores.length : null;
    const averagePct = pcts.length ? pcts.reduce((sum, value) => sum + value, 0) / pcts.length : null;

    return {
      title: assignment.title,
      className: assignment.classRoom.name,
      totalMarks: assignment.totalMarks,
      totalStudents: enrollments.length,
      submittedCount,
      gradedCount,
      average: averageRaw == null ? null : { marks: averageRaw, pct: averagePct },
      max: graded.length
        ? { marks: Math.max(...rawScores), pct: Math.max(...pcts) }
        : null,
      min: graded.length
        ? { marks: Math.min(...rawScores), pct: Math.min(...pcts) }
        : null,
      ranking,
    };
  }

  private async getClassSummary(classId: string) {
    const classRoom = await this.prisma.teacherClass.findUniqueOrThrow({
      where: { id: classId },
      include: {
        teacher: { select: { id: true, name: true } },
        _count: {
          select: {
            enrollments: { where: { status: ClassEnrollmentStatus.ACTIVE } },
            assignments: {
              where: { status: { in: [AssignmentStatus.PUBLISHED, AssignmentStatus.CLOSED] } },
            },
          },
        },
      },
    });
    return {
      id: classRoom.id,
      name: classRoom.name,
      gradeLevel: classRoom.gradeLevel,
      section: classRoom.section,
      joinCode: classRoom.joinCode,
      teacher: classRoom.teacher,
      studentCount: classRoom._count.enrollments,
      publishedAssignmentCount: classRoom._count.assignments,
    };
  }

  private async requireTenant(tenantId: string) {
    const tenant = await this.prisma.tenant.findUnique({
      where: { id: tenantId },
      select: { id: true, name: true, code: true, joinToken: true, status: true },
    });
    if (!tenant) throw new NotFoundException('School not found');
    return tenant;
  }

  private async requireSchoolTeacher(tenantId: string, teacherId: string) {
    const teacher = await this.prisma.user.findUnique({
      where: { id: teacherId },
      select: { id: true, name: true, email: true, role: true, tenantId: true, deletedAt: true },
    });
    if (!teacher || teacher.deletedAt || teacher.role !== UserRole.TEACHER) {
      throw new NotFoundException('Teacher not found');
    }
    if (teacher.tenantId !== tenantId) {
      throw new ForbiddenException('Teacher is not in this school');
    }
    return teacher;
  }

  private async requireSchoolClass(tenantId: string, classId: string) {
    const classRoom = await this.prisma.teacherClass.findUnique({
      where: { id: classId },
      select: { id: true, name: true, teacherId: true, tenantId: true, archivedAt: true },
    });
    if (!classRoom || classRoom.archivedAt) throw new NotFoundException('Class not found');
    if (classRoom.tenantId !== tenantId) throw new ForbiddenException('Class is not in this school');
    return classRoom;
  }
}