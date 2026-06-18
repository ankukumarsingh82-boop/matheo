import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import {
  AssignmentKind,
  AssignmentStatus,
  AssignmentSubmissionStatus,
  ClassEnrollmentStatus,
  GradeLevel,
  KnowledgeSourceKind,
  KnowledgeSourceScope,
  UserRole,
} from '@prisma/client';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { CreateClassDto } from './dto/create-class.dto';
import { CreateKnowledgeItemDto } from './dto/create-knowledge-item.dto';
import { CreateAssignmentDto } from './dto/create-assignment.dto';
import { GradeSubmissionDto } from './dto/grade-submission.dto';
import { AddStudentDto, UpdateJoinCodeDto } from './dto/manage-student.dto';
import { CreateAnnouncementDto } from './dto/create-announcement.dto';

type Requester = {
  id: string;
  role: UserRole;
  tenantId: string | null;
  name: string;
};

@Injectable()
export class TeacherClassroomService {
  constructor(private readonly prisma: PrismaService) {}

  async listClasses(userId: string) {
    const requester = await this.getRequester(userId);
    this.assertTeacherOrAdmin(requester);
    const classes = await this.prisma.teacherClass.findMany({
      where: requester.role === UserRole.ADMIN ? {} : { teacherId: userId },
      orderBy: { updatedAt: 'desc' },
      include: {
        _count: {
          select: {
            assignments: true,
            enrollments: { where: { status: ClassEnrollmentStatus.ACTIVE } },
          },
        },
        assignments: {
          select: {
            submissions: {
              where: { status: AssignmentSubmissionStatus.SUBMITTED },
              select: { id: true },
            },
          },
        },
      },
    });

    return classes.map((classRoom) => ({
      id: classRoom.id,
      name: classRoom.name,
      subject: classRoom.subject,
      gradeLevel: classRoom.gradeLevel,
      section: classRoom.section,
      studentCount: classRoom._count.enrollments,
      assignmentCount: classRoom._count.assignments,
      pendingSubmissionsCount: classRoom.assignments.reduce((sum, assignment) => sum + assignment.submissions.length, 0),
      joinCode: classRoom.joinCode,
      joinCodeEnabled: classRoom.joinCodeEnabled,
      updatedAt: classRoom.updatedAt,
    }));
  }

  async createClass(userId: string, dto: CreateClassDto) {
    const requester = await this.getRequester(userId);
    this.assertTeacherOrAdmin(requester);
    const joinCode = await this.generateUniqueJoinCode(dto.subject ?? 'math');
    const classRoom = await this.prisma.teacherClass.create({
      data: {
        teacherId: userId,
        tenantId: requester.tenantId,
        name: dto.name,
        subject: dto.subject ?? 'math',
        gradeLevel: dto.gradeLevel,
        section: dto.section,
        description: dto.description,
        joinCode,
      },
      include: {
        _count: {
          select: {
            assignments: true,
            enrollments: { where: { status: ClassEnrollmentStatus.ACTIVE } },
          },
        },
      },
    });
    return this.toClassRow(classRoom);
  }

  async getClass(userId: string, classId: string) {
    const classRoom = await this.getAccessibleClass(userId, classId);
    const counts = await this.prisma.teacherClass.findUniqueOrThrow({
      where: { id: classId },
      include: {
        _count: {
          select: {
            assignments: true,
            enrollments: { where: { status: ClassEnrollmentStatus.ACTIVE } },
          },
        },
      },
    });
    return this.toClassRow({ ...classRoom, _count: counts._count });
  }

  async listStudents(userId: string, classId: string) {
    await this.getAccessibleClass(userId, classId);
    const enrollments = await this.prisma.classEnrollment.findMany({
      where: { classId, status: ClassEnrollmentStatus.ACTIVE },
      orderBy: { joinedAt: 'desc' },
      include: {
        student: {
          select: {
            id: true,
            name: true,
            email: true,
            gradeLevel: true,
            schoolLevel: true,
            createdAt: true,
          },
        },
      },
    });
    return enrollments.map((row) => row.student);
  }

  async addStudent(userId: string, classId: string, dto: AddStudentDto) {
    await this.getAccessibleClass(userId, classId);
    const student = await this.findStudent(dto);
    return this.prisma.classEnrollment.upsert({
      where: { classId_studentId: { classId, studentId: student.id } },
      create: { classId, studentId: student.id, status: ClassEnrollmentStatus.ACTIVE },
      update: { status: ClassEnrollmentStatus.ACTIVE, archivedAt: null },
      include: {
        student: {
          select: { id: true, name: true, email: true, gradeLevel: true, schoolLevel: true, createdAt: true },
        },
      },
    }).then((enrollment) => enrollment.student);
  }

  async removeStudent(userId: string, classId: string, studentId: string) {
    await this.getAccessibleClass(userId, classId);
    await this.prisma.classEnrollment.delete({
      where: { classId_studentId: { classId, studentId } },
    }).catch(() => {
      throw new NotFoundException('Enrollment not found');
    });
    return { ok: true };
  }

  async archiveStudent(userId: string, classId: string, studentId: string) {
    await this.getAccessibleClass(userId, classId);
    return this.prisma.classEnrollment.update({
      where: { classId_studentId: { classId, studentId } },
      data: { status: ClassEnrollmentStatus.ARCHIVED, archivedAt: new Date() },
    }).catch(() => {
      throw new NotFoundException('Enrollment not found');
    });
  }

  async listKnowledge(userId: string, classId: string) {
    await this.getAccessibleClass(userId, classId);
    return this.prisma.classKnowledgeItem.findMany({
      where: { classId },
      orderBy: { createdAt: 'desc' },
    });
  }

  async createTextKnowledge(userId: string, classId: string, dto: CreateKnowledgeItemDto) {
    const classRoom = await this.getAccessibleClass(userId, classId);
    return this.prisma.classKnowledgeItem.create({
      data: {
        tenantId: classRoom.tenantId,
        classId,
        createdById: userId,
        kind: dto.kind ?? KnowledgeSourceKind.TEACHER_NOTE,
        scope: KnowledgeSourceScope.CLASS,
        title: dto.title,
        description: dto.description,
        subject: classRoom.subject,
        gradeLevel: dto.gradeLevel ?? classRoom.gradeLevel,
        chapter: dto.chapter,
        topic: dto.topic,
        textContent: dto.textContent,
      },
    });
  }

  async createPdfKnowledge(userId: string, classId: string, dto: CreateKnowledgeItemDto) {
    const classRoom = await this.getAccessibleClass(userId, classId);
    return this.prisma.classKnowledgeItem.create({
      data: {
        tenantId: classRoom.tenantId,
        classId,
        createdById: userId,
        kind: KnowledgeSourceKind.TEACHER_PDF,
        scope: KnowledgeSourceScope.CLASS,
        title: dto.title,
        description: dto.description,
        subject: classRoom.subject,
        gradeLevel: dto.gradeLevel ?? classRoom.gradeLevel,
        chapter: dto.chapter,
        topic: dto.topic,
        fileUrl: dto.fileUrl,
        fileName: dto.fileName,
        mimeType: dto.mimeType,
      },
    });
  }

  async listGlobalKnowledge(userId: string, classId: string) {
    const classRoom = await this.getAccessibleClass(userId, classId);
    return this.prisma.classKnowledgeItem.findMany({
      where: {
        scope: KnowledgeSourceScope.GLOBAL,
        kind: { in: [KnowledgeSourceKind.NCERT, KnowledgeSourceKind.NCERT_EXEMPLAR, KnowledgeSourceKind.GLOBAL_CURRICULUM] },
        gradeLevel: classRoom.gradeLevel ?? undefined,
        subject: classRoom.subject,
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async listAssignments(userId: string, classId: string) {
    await this.getAccessibleClass(userId, classId);
    return this.prisma.classAssignment.findMany({
      where: { classId },
      orderBy: [{ status: 'asc' }, { dueAt: 'asc' }, { createdAt: 'desc' }],
    });
  }

  async createAssignment(userId: string, classId: string, dto: CreateAssignmentDto) {
    const classRoom = await this.getAccessibleClass(userId, classId);
    return this.prisma.classAssignment.create({
      data: {
        tenantId: classRoom.tenantId,
        classId,
        createdById: userId,
        title: dto.title,
        instructions: dto.instructions,
        kind: dto.kind ?? AssignmentKind.TEXT,
        status: dto.status ?? AssignmentStatus.DRAFT,
        fileUrl: dto.fileUrl,
        fileName: dto.fileName,
        mimeType: dto.mimeType,
        totalMarks: dto.totalMarks,
        dueAt: this.parseOptionalDate(dto.dueAt),
        publishedAt: dto.status === AssignmentStatus.PUBLISHED ? new Date() : undefined,
      },
    });
  }

  async publishAssignment(userId: string, classId: string, assignmentId: string) {
    await this.getAccessibleAssignment(userId, classId, assignmentId);
    const students = await this.prisma.classEnrollment.findMany({
      where: { classId, status: ClassEnrollmentStatus.ACTIVE },
      select: { studentId: true },
    });
    return this.prisma.$transaction(async (tx) => {
      const assignment = await tx.classAssignment.update({
        where: { id: assignmentId },
        data: { status: AssignmentStatus.PUBLISHED, publishedAt: new Date(), closedAt: null },
      });
      if (students.length) {
        await tx.assignmentSubmission.createMany({
          data: students.map((student) => ({
            assignmentId,
            studentId: student.studentId,
            status: AssignmentSubmissionStatus.NOT_STARTED,
            maxMarks: assignment.totalMarks,
          })),
          skipDuplicates: true,
        });
      }
      return assignment;
    });
  }

  async closeAssignment(userId: string, classId: string, assignmentId: string) {
    await this.getAccessibleAssignment(userId, classId, assignmentId);
    return this.prisma.classAssignment.update({
      where: { id: assignmentId },
      data: { status: AssignmentStatus.CLOSED, closedAt: new Date() },
    });
  }

  async listSubmissions(userId: string, classId: string, assignmentId: string) {
    await this.getAccessibleAssignment(userId, classId, assignmentId);
    return this.prisma.assignmentSubmission.findMany({
      where: { assignmentId },
      orderBy: { updatedAt: 'desc' },
      include: {
        student: { select: { id: true, name: true, email: true, gradeLevel: true } },
        answerCopies: true,
      },
    });
  }

  async gradeSubmission(userId: string, classId: string, assignmentId: string, submissionId: string, dto: GradeSubmissionDto) {
    await this.getAccessibleAssignment(userId, classId, assignmentId);
    const submission = await this.prisma.assignmentSubmission.findFirst({
      where: { id: submissionId, assignmentId },
      select: { id: true },
    });
    if (!submission) throw new NotFoundException('Submission not found');
    return this.prisma.assignmentSubmission.update({
      where: { id: submissionId },
      data: {
        marksScored: dto.marksScored,
        maxMarks: dto.maxMarks,
        teacherNote: dto.teacherNote,
        gradedById: userId,
        status: AssignmentSubmissionStatus.GRADED,
        gradedAt: new Date(),
      },
    });
  }

  async getStudentAnalytics(userId: string, classId: string, studentId: string) {
    await this.getAccessibleClass(userId, classId);
    await this.assertStudentInClass(classId, studentId);
    const [student, submissions, attempts, mastery, errorPatterns] = await Promise.all([
      this.prisma.user.findUniqueOrThrow({
        where: { id: studentId },
        select: { id: true, name: true, email: true, gradeLevel: true },
      }),
      this.prisma.assignmentSubmission.findMany({
        where: { studentId, assignment: { classId } },
        orderBy: { updatedAt: 'desc' },
        include: {
          assignment: { select: { id: true, title: true, dueAt: true, status: true } },
          answerCopies: true,
        },
      }),
      this.prisma.attempt.findMany({
        where: { userId: studentId },
        orderBy: { createdAt: 'desc' },
        take: 80,
        include: { problem: { select: { id: true, source: true } } },
      }),
      this.prisma.masteryTrajectory.findMany({
        where: { userId: studentId },
        orderBy: { masteryScore: 'asc' },
        include: { concept: { select: { id: true, code: true, name: true } } },
      }),
      this.prisma.errorPatternProfile.findMany({
        where: { userId: studentId, status: 'ACTIVE' },
        orderBy: [{ recentFrequency: 'desc' }, { frequency: 'desc' }],
        include: { concept: { select: { id: true, code: true, name: true } } },
      }),
    ]);

    const conceptRow = (row: (typeof mastery)[number]) => ({
      conceptId: row.conceptId,
      code: row.concept.code,
      name: row.concept.name,
      masteryScore: row.masteryScore,
      trend: row.trend,
      evidenceCount: row.evidenceCount,
    });

    return {
      student: {
        id: student.id,
        name: student.name,
        email: student.email,
        gradeLevel: student.gradeLevel,
      },
      assignments: submissions.map((submission) => ({
        assignmentId: submission.assignment.id,
        title: submission.assignment.title,
        dueAt: submission.assignment.dueAt,
        status: submission.status,
        submittedAt: submission.submittedAt,
        marksScored: submission.marksScored,
        maxMarks: submission.maxMarks,
        answerCopies: submission.answerCopies.map((copy) => ({
          id: copy.id,
          kind: copy.kind,
          fileUrl: copy.fileUrl,
          fileName: copy.fileName,
          textContent: copy.textContent,
          ocrText: copy.ocrText,
        })),
      })),
      masteryAttempts: attempts.map((attempt) => ({
        attemptId: attempt.id,
        problemId: attempt.problemId,
        source: attempt.problem.source,
        isCorrect: attempt.isCorrect,
        durationSec: attempt.durationSec,
        errorCodes: attempt.errorCodes,
        stepByStepInput: attempt.stepByStepInput,
        createdAt: attempt.createdAt,
      })),
      weakConcepts: mastery.filter((row) => row.masteryScore >= 35 && row.masteryScore < 60).map(conceptRow),
      veryWeakConcepts: mastery.filter((row) => row.masteryScore < 35).map(conceptRow),
      errorPatternProfile: errorPatterns.map((pattern) => ({
        errorCode: pattern.errorCode,
        frequency: pattern.frequency,
        recentFrequency: pattern.recentFrequency,
        severity: pattern.severity,
        llmSummary: pattern.llmSummary,
        concept: pattern.concept,
      })),
    };
  }

  async listAnnouncements(userId: string, classId: string) {
    await this.getAccessibleClass(userId, classId);
    return this.prisma.classAnnouncement.findMany({
      where: { classId },
      orderBy: [{ pinned: 'desc' }, { publishedAt: 'desc' }],
    });
  }

  async createAnnouncement(userId: string, classId: string, dto: CreateAnnouncementDto) {
    await this.getAccessibleClass(userId, classId);
    return this.prisma.classAnnouncement.create({
      data: {
        classId,
        teacherId: userId,
        title: dto.title,
        body: dto.body,
        pinned: dto.pinned ?? false,
        expiresAt: this.parseOptionalDate(dto.expiresAt),
      },
    });
  }

  async updateAnnouncement(userId: string, classId: string, announcementId: string, dto: Partial<CreateAnnouncementDto>) {
    await this.getAccessibleClass(userId, classId);
    await this.assertAnnouncementInClass(classId, announcementId);
    return this.prisma.classAnnouncement.update({
      where: { id: announcementId },
      data: {
        title: dto.title,
        body: dto.body,
        pinned: dto.pinned,
        expiresAt: dto.expiresAt === undefined ? undefined : this.parseOptionalDate(dto.expiresAt),
      },
    });
  }

  async deleteAnnouncement(userId: string, classId: string, announcementId: string) {
    await this.getAccessibleClass(userId, classId);
    await this.assertAnnouncementInClass(classId, announcementId);
    await this.prisma.classAnnouncement.delete({ where: { id: announcementId } });
    return { ok: true };
  }

  async regenerateJoinCode(userId: string, classId: string) {
    const classRoom = await this.getAccessibleClass(userId, classId);
    const joinCode = await this.generateUniqueJoinCode(classRoom.subject);
    await this.prisma.teacherClass.update({
      where: { id: classId },
      data: { joinCode, joinCodeEnabled: true },
    });
    return { joinCode };
  }

  async updateJoinCode(userId: string, classId: string, dto: UpdateJoinCodeDto) {
    await this.getAccessibleClass(userId, classId);
    return this.prisma.teacherClass.update({
      where: { id: classId },
      data: {
        joinCodeEnabled: dto.enabled,
        joinCodeExpiresAt: dto.expiresAt === undefined ? undefined : this.parseOptionalDate(dto.expiresAt),
      },
      select: { joinCode: true, joinCodeEnabled: true, joinCodeExpiresAt: true },
    });
  }

  async previewJoinCode(joinCode: string) {
    const classRoom = await this.getClassByJoinCode(joinCode);
    return {
      id: classRoom.id,
      name: classRoom.name,
      subject: classRoom.subject,
      gradeLevel: classRoom.gradeLevel,
      section: classRoom.section,
      teacher: classRoom.teacher,
    };
  }

  async joinByCode(userId: string, joinCode: string) {
    const requester = await this.getRequester(userId);
    if (requester.role !== UserRole.STUDENT) throw new ForbiddenException('Student role required');
    const classRoom = await this.getClassByJoinCode(joinCode);
    return this.prisma.classEnrollment.upsert({
      where: { classId_studentId: { classId: classRoom.id, studentId: userId } },
      create: { classId: classRoom.id, studentId: userId, status: ClassEnrollmentStatus.ACTIVE },
      update: { status: ClassEnrollmentStatus.ACTIVE, archivedAt: null },
    });
  }

  async getAccessibleClass(userId: string, classId: string) {
    const requester = await this.getRequester(userId);
    this.assertTeacherOrAdmin(requester);
    const classRoom = await this.prisma.teacherClass.findUnique({
      where: { id: classId },
    });
    if (!classRoom) throw new NotFoundException('Class not found');
    if (requester.role === UserRole.ADMIN) return classRoom;
    if (classRoom.teacherId !== userId) throw new ForbiddenException('Cannot access this class');
    return classRoom;
  }

  private async getAccessibleAssignment(userId: string, classId: string, assignmentId: string) {
    await this.getAccessibleClass(userId, classId);
    const assignment = await this.prisma.classAssignment.findFirst({
      where: { id: assignmentId, classId },
    });
    if (!assignment) throw new NotFoundException('Assignment not found');
    return assignment;
  }

  private async getRequester(userId: string): Promise<Requester> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, role: true, tenantId: true, name: true },
    });
    if (!user) throw new ForbiddenException('Requester not found');
    return user;
  }

  private assertTeacherOrAdmin(requester: Requester) {
    if (requester.role !== UserRole.TEACHER && requester.role !== UserRole.ADMIN) {
      throw new ForbiddenException('Teacher role required');
    }
  }

  private async findStudent(dto: AddStudentDto) {
    if (!dto.studentId && !dto.email) throw new BadRequestException('studentId or email is required');
    const student = await this.prisma.user.findFirst({
      where: {
        role: UserRole.STUDENT,
        deletedAt: null,
        ...(dto.studentId ? { id: dto.studentId } : { email: dto.email }),
      },
      select: { id: true },
    });
    if (!student) throw new NotFoundException('Student not found');
    return student;
  }

  private async assertStudentInClass(classId: string, studentId: string) {
    const enrollment = await this.prisma.classEnrollment.findUnique({
      where: { classId_studentId: { classId, studentId } },
      select: { status: true },
    });
    if (!enrollment || enrollment.status !== ClassEnrollmentStatus.ACTIVE) {
      throw new ForbiddenException('Student is not enrolled in this class');
    }
  }

  private async assertAnnouncementInClass(classId: string, announcementId: string) {
    const announcement = await this.prisma.classAnnouncement.findFirst({
      where: { id: announcementId, classId },
      select: { id: true },
    });
    if (!announcement) throw new NotFoundException('Announcement not found');
  }

  private async getClassByJoinCode(joinCode: string) {
    const classRoom = await this.prisma.teacherClass.findUnique({
      where: { joinCode: joinCode.toUpperCase() },
      include: { teacher: { select: { id: true, name: true } } },
    });
    if (!classRoom) throw new NotFoundException('Class code not found');
    if (!classRoom.joinCodeEnabled) throw new ForbiddenException('Class code is disabled');
    if (classRoom.joinCodeExpiresAt && classRoom.joinCodeExpiresAt.getTime() < Date.now()) {
      throw new ForbiddenException('Class code has expired');
    }
    return classRoom;
  }

  private parseOptionalDate(value?: string | null) {
    if (value === undefined) return undefined;
    if (value === null || value === '') return null;
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) throw new BadRequestException('Invalid date');
    return date;
  }

  private async generateUniqueJoinCode(subject: string) {
    const prefix = this.joinCodePrefix(subject);
    for (let i = 0; i < 8; i += 1) {
      const code = `${prefix}-${this.randomCodePart()}`;
      const existing = await this.prisma.teacherClass.findUnique({ where: { joinCode: code }, select: { id: true } });
      if (!existing) return code;
    }
    throw new BadRequestException('Could not generate join code');
  }

  private joinCodePrefix(subject: string) {
    const cleaned = subject.replace(/[^a-zA-Z]/g, '').slice(0, 3).toUpperCase();
    return cleaned.length >= 3 ? cleaned : 'MTH';
  }

  private randomCodePart() {
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let value = '';
    for (let i = 0; i < 4; i += 1) {
      value += alphabet[Math.floor(Math.random() * alphabet.length)];
    }
    return value;
  }

  private toClassRow(classRoom: {
    id: string;
    name: string;
    subject: string;
    gradeLevel: GradeLevel | null;
    section: string | null;
    joinCode?: string | null;
    joinCodeEnabled?: boolean;
    updatedAt: Date;
    _count: { enrollments: number; assignments: number };
  }) {
    return {
      id: classRoom.id,
      name: classRoom.name,
      subject: classRoom.subject,
      gradeLevel: classRoom.gradeLevel,
      section: classRoom.section,
      studentCount: classRoom._count.enrollments,
      assignmentCount: classRoom._count.assignments,
      joinCode: classRoom.joinCode,
      joinCodeEnabled: classRoom.joinCodeEnabled,
      updatedAt: classRoom.updatedAt,
    };
  }
}
