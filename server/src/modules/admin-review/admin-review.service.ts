import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import type { StringValue } from 'ms';
import { ClassEnrollmentStatus, UserRole } from '@prisma/client';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { StorageService } from '../../infrastructure/storage/storage.service';
import { WorksheetPdfService } from '../teacher-classroom/worksheet-pdf.service';
import { parseGradingArtifacts } from '../assignment-grading/grading-artifacts';
import { isReviewDeniedEmail, parseDeniedEmailDomains } from './review-denylist';

export type AdminReviewFilePayload = {
  buffer: Buffer;
  contentType: string;
  fileName: string;
};
@Injectable()
export class AdminReviewService {
  private readonly deniedDomains: string[];

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly worksheetPdf: WorksheetPdfService,
    private readonly jwt: JwtService,
    config: ConfigService,
  ) {
    this.deniedDomains = parseDeniedEmailDomains(
      config.get<string>('REVIEW_DENIED_EMAIL_DOMAINS'),
    );
  }

  private isDenied(email: string | null | undefined): boolean {
    return isReviewDeniedEmail(email, this.deniedDomains);
  }

  async listTeachers() {
    const [classes, teachers] = await Promise.all([
      this.prisma.teacherClass.findMany({
        select: {
          id: true,
          teacherId: true,
          teacher: { select: { id: true, name: true, email: true, role: true } },
          tenant: { select: { id: true, name: true, code: true } },
        },
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.user.findMany({
        where: { role: UserRole.TEACHER, deletedAt: null },
        select: { id: true, name: true, email: true },
      }),
    ]);

    const byTeacher = new Map<
      string,
      {
        id: string;
        name: string | null;
        email: string | null;
        role: UserRole;
        classCount: number;
        tenants: Array<{ id: string; name: string; code: string }>;
      }
    >();

    for (const row of classes) {
      if (!row.teacherId || !row.teacher) continue;
      if (this.isDenied(row.teacher.email)) continue;
      const existing = byTeacher.get(row.teacherId);
      if (existing) {
        existing.classCount += 1;
        if (row.tenant && !existing.tenants.some((t) => t.id === row.tenant!.id)) {
          existing.tenants.push(row.tenant);
        }
      } else {
        byTeacher.set(row.teacherId, {
          id: row.teacher.id,
          name: row.teacher.name,
          email: row.teacher.email,
          role: row.teacher.role,
          classCount: 1,
          tenants: row.tenant ? [row.tenant] : [],
        });
      }
    }

    for (const teacher of teachers) {
      if (this.isDenied(teacher.email) || byTeacher.has(teacher.id)) continue;
      byTeacher.set(teacher.id, {
        id: teacher.id,
        name: teacher.name,
        email: teacher.email,
        role: UserRole.TEACHER,
        classCount: 0,
        tenants: [],
      });
    }

    return {
      items: [...byTeacher.values()].sort((a, b) =>
        (a.name ?? a.email ?? '').localeCompare(b.name ?? b.email ?? ''),
      ),
    };
  }

  async impersonate(adminId: string, teacherId: string) {
    if (adminId === teacherId) {
      throw new ForbiddenException('cannot impersonate yourself');
    }
    const teacher = await this.prisma.user.findUnique({
      where: { id: teacherId },
      select: { id: true, name: true, email: true, role: true, deletedAt: true },
    });
    if (!teacher || teacher.deletedAt || teacher.role !== UserRole.TEACHER) {
      throw new NotFoundException('Teacher not found');
    }
    const accessToken = this.jwt.sign(
      { sub: teacher.id, act: adminId },
      { expiresIn: '60m' as StringValue },
    );
    return {
      accessToken,
      teacher: { id: teacher.id, name: teacher.name, email: teacher.email },
    };
  }

  async listTeacherClasses(teacherId: string) {
    const teacher = await this.prisma.user.findUnique({
      where: { id: teacherId },
      select: { id: true, name: true, email: true, role: true },
    });
    if (!teacher || (teacher.role !== UserRole.TEACHER && teacher.role !== UserRole.ADMIN)) {
      throw new NotFoundException('Teacher not found');
    }
    if (this.isDenied(teacher.email)) throw new NotFoundException('Teacher not found');

    const classes = await this.prisma.teacherClass.findMany({
      where: { teacherId },
      select: {
        id: true,
        name: true,
        gradeLevel: true,
        subject: true,
        createdAt: true,
        tenant: { select: { id: true, name: true, code: true } },
        _count: { select: { worksheetDrafts: true, enrollments: true } },
      },
      orderBy: { createdAt: 'desc' },
    });

    return {
      teacher: { id: teacher.id, name: teacher.name, email: teacher.email, role: teacher.role },
      items: classes.map((c) => ({
        id: c.id,
        name: c.name,
        gradeLevel: c.gradeLevel,
        subject: c.subject,
        createdAt: c.createdAt,
        tenant: c.tenant,
        worksheetCount: c._count.worksheetDrafts,
        studentCount: c._count.enrollments,
      })),
    };
  }

  async listClassWorksheets(classId: string) {
    const classRoom = await this.requireAccessibleClass(classId);

    const drafts = await this.prisma.worksheetDraft.findMany({
      where: { classId },
      select: {
        id: true,
        title: true,
        sourceKind: true,
        status: true,
        createdAt: true,
        updatedAt: true,
        publishedAt: true,
        metadata: true,
        uploadedFileUrl: true,
        uploadedFileName: true,
        _count: { select: { questions: true } },
        publishedAssignments: {
          select: { id: true, status: true, title: true, publishedAt: true },
          take: 1,
          orderBy: { createdAt: 'desc' },
        },
      },
      orderBy: { updatedAt: 'desc' },
    });

    return {
      classRoom: {
        id: classRoom.id,
        name: classRoom.name,
        teacher: classRoom.teacher,
      },
      items: drafts.map((draft) => {
        const metadata = (draft.metadata ?? {}) as Record<string, unknown>;
        const mode = typeof metadata.mode === 'string' ? metadata.mode : null;
        return {
          id: draft.id,
          title: draft.title,
          sourceKind: draft.sourceKind,
          status: draft.status,
          mode,
          createdAt: draft.createdAt,
          updatedAt: draft.updatedAt,
          publishedAt: draft.publishedAt,
          questionCount: draft._count.questions,
          hasUpload: Boolean(draft.uploadedFileUrl),
          uploadedFileName: draft.uploadedFileName,
          assignment: draft.publishedAssignments[0] ?? null,
        };
      }),
    };
  }

  async getWorksheetDetail(worksheetId: string) {
    const draft = await this.prisma.worksheetDraft.findUnique({
      where: { id: worksheetId },
      include: {
        questions: { orderBy: { position: 'asc' } },
        classRoom: {
          select: {
            id: true,
            name: true,
            teacher: { select: { id: true, name: true, email: true } },
          },
        },
        publishedAssignments: {
          select: { id: true, status: true, title: true, publishedAt: true },
          take: 1,
          orderBy: { createdAt: 'desc' },
        },
      },
    });
    if (!draft) throw new NotFoundException('Worksheet not found');
    if (this.isDenied(draft.classRoom.teacher?.email)) {
      throw new NotFoundException('Worksheet not found');
    }

    const metadata = (draft.metadata ?? {}) as Record<string, unknown>;
    const mode = typeof metadata.mode === 'string' ? metadata.mode : null;
    const questionPaperOcr = metadata.questionPaperOcr ?? null;
    const sections = Array.isArray(metadata.sections) ? metadata.sections : [];
    const extractionError =
      typeof metadata.extractionError === 'string' ? metadata.extractionError : null;

    return {
      id: draft.id,
      title: draft.title,
      sourceKind: draft.sourceKind,
      status: draft.status,
      mode,
      subject: draft.subject,
      gradeLevel: draft.gradeLevel,
      bookLabel: draft.bookLabel,
      chapterLabel: draft.chapterLabel,
      instructions: draft.instructions,
      createdAt: draft.createdAt,
      updatedAt: draft.updatedAt,
      publishedAt: draft.publishedAt,
      classRoom: {
        id: draft.classRoom.id,
        name: draft.classRoom.name,
        teacher: draft.classRoom.teacher,
      },
      assignment: draft.publishedAssignments[0] ?? null,
      hasUpload: Boolean(draft.uploadedFileUrl),
      uploadedFileName: draft.uploadedFileName,
      questionPaperOcr,
      extractionError,
      sections,
      questions: draft.questions.map((q) => ({
        id: q.id,
        position: q.position,
        kind: q.kind,
        prompt: q.prompt,
        answer: q.answer,
        marks: q.marks,
        options: q.options,
        solution: q.solution,
        sourceLabel: q.sourceLabel,
        questionRef: q.questionRef,
        metadata: q.metadata,
      })),
      fileProxyPath: draft.uploadedFileUrl
        ? `/admin/review/worksheets/${draft.id}/file`
        : null,
      pdfProxyPath: `/admin/review/worksheets/${draft.id}/pdf`,
    };
  }

  async listWorksheetStudents(worksheetId: string) {
    const draft = await this.prisma.worksheetDraft.findUnique({
      where: { id: worksheetId },
      select: {
        id: true,
        title: true,
        classId: true,
        classRoom: {
          select: {
            id: true,
            name: true,
            teacher: { select: { id: true, name: true, email: true } },
          },
        },
        publishedAssignments: {
          select: { id: true },
          take: 1,
          orderBy: { createdAt: 'desc' },
        },
      },
    });
    if (!draft) throw new NotFoundException('Worksheet not found');
    if (this.isDenied(draft.classRoom.teacher?.email)) {
      throw new NotFoundException('Worksheet not found');
    }

    const assignmentId = draft.publishedAssignments[0]?.id ?? null;
    const enrollments = await this.prisma.classEnrollment.findMany({
      where: { classId: draft.classId, status: ClassEnrollmentStatus.ACTIVE },
      select: {
        student: { select: { id: true, name: true, email: true } },
      },
      orderBy: { joinedAt: 'asc' },
    });

    const submissions = assignmentId
      ? await this.prisma.assignmentSubmission.findMany({
          where: { assignmentId },
          select: {
            id: true,
            studentId: true,
            status: true,
            gradingStatus: true,
            marksScored: true,
            maxMarks: true,
            submittedAt: true,
            gradedAt: true,
          },
        })
      : [];
    const submissionByStudent = new Map(submissions.map((s) => [s.studentId, s]));

    const items = enrollments
      .filter((e) => !this.isDenied(e.student.email))
      .map((e) => {
        const submission = submissionByStudent.get(e.student.id) ?? null;
        const notSubmitted =
          !submission ||
          submission.status === 'NOT_STARTED' ||
          (!submission.submittedAt && submission.gradingStatus === 'NOT_SUBMITTED');
        return {
          student: e.student,
          notSubmitted,
          label: notSubmitted ? 'not submitted' : null,
          submission: submission
            ? {
                id: submission.id,
                status: submission.status,
                gradingStatus: submission.gradingStatus,
                marksScored: submission.marksScored,
                maxMarks: submission.maxMarks,
                submittedAt: submission.submittedAt,
                gradedAt: submission.gradedAt,
              }
            : null,
        };
      });

    return {
      worksheet: {
        id: draft.id,
        title: draft.title,
        classRoom: draft.classRoom,
        assignmentId,
      },
      items,
    };
  }

  async getSubmissionDetail(submissionId: string) {
    const submission = await this.prisma.assignmentSubmission.findUnique({
      where: { id: submissionId },
      include: {
        student: { select: { id: true, name: true, email: true } },
        answerCopies: {
          orderBy: { createdAt: 'asc' },
          select: {
            id: true,
            kind: true,
            fileName: true,
            mimeType: true,
            sizeBytes: true,
            createdAt: true,
          },
        },
        assignment: {
          select: {
            id: true,
            title: true,
            classRoom: {
              select: {
                id: true,
                name: true,
                teacher: { select: { id: true, name: true, email: true } },
              },
            },
            worksheetDraft: { select: { id: true, title: true } },
          },
        },
      },
    });
    if (!submission) throw new NotFoundException('Submission not found');
    if (
      this.isDenied(submission.student.email) ||
      this.isDenied(submission.assignment.classRoom.teacher?.email)
    ) {
      throw new NotFoundException('Submission not found');
    }

    const artifacts = parseGradingArtifacts(submission.gradingArtifacts);
    const ocrCaptured = typeof artifacts.rawAnswerSheetOcr === 'string';
    const cleanedCaptured = typeof artifacts.cleanedAnswerSheetOcr === 'string';
    const slicerCaptured =
      Boolean(artifacts.slices && Object.keys(artifacts.slices).length > 0)
      || typeof artifacts.sliceHints === 'string';
    const extractCaptured =
      Array.isArray(artifacts.extractedAnswers) && artifacts.extractedAnswers.length > 0;
    const mappingCaptured =
      Array.isArray(artifacts.questionMapping) && artifacts.questionMapping.length > 0;
    const promptsCaptured = Array.isArray(artifacts.markingPrompts) && artifacts.markingPrompts.length > 0;
    const promptsReason = !promptsCaptured
      ? ocrCaptured
        ? 'corrector_omitted_rendered_prompt'
        : 'pre_deploy_or_incomplete'
      : null;

    return {
      id: submission.id,
      status: submission.status,
      gradingStatus: submission.gradingStatus,
      gradingProgress: submission.gradingProgress,
      marksScored: submission.marksScored,
      maxMarks: submission.maxMarks,
      submittedAt: submission.submittedAt,
      gradedAt: submission.gradedAt,
      student: submission.student,
      assignment: {
        id: submission.assignment.id,
        title: submission.assignment.title,
        classRoom: submission.assignment.classRoom,
        worksheet: submission.assignment.worksheetDraft,
      },
      answerCopies: submission.answerCopies.map((copy) => ({
        ...copy,
        fileProxyPath: `/admin/review/submissions/${submission.id}/files/${copy.id}`,
      })),
      artifacts: {
        ocr: ocrCaptured
          ? {
              captured: true as const,
              text: artifacts.rawAnswerSheetOcr!,
              capturedAt: artifacts.ocrCapturedAt ?? null,
            }
          : { captured: false as const, text: null, capturedAt: null },
        cleanedOcr: cleanedCaptured
          ? {
              captured: true as const,
              text: artifacts.cleanedAnswerSheetOcr!,
              capturedAt: artifacts.cleanedOcrCapturedAt ?? null,
            }
          : { captured: false as const, text: null, capturedAt: null },
        slicer: slicerCaptured
          ? {
              captured: true as const,
              slices: artifacts.slices ?? {},
              sliceHints: artifacts.sliceHints ?? null,
              capturedAt: artifacts.slicerCapturedAt ?? null,
            }
          : {
              captured: false as const,
              slices: {},
              sliceHints: null,
              capturedAt: null,
            },
        extract: extractCaptured
          ? {
              captured: true as const,
              items: artifacts.extractedAnswers!,
              telemetry: artifacts.extractionTelemetry ?? null,
              capturedAt: artifacts.extractCapturedAt ?? null,
            }
          : {
              captured: false as const,
              items: [],
              telemetry: null,
              capturedAt: null,
            },
        mapping: mappingCaptured
          ? {
              captured: true as const,
              items: artifacts.questionMapping!,
              capturedAt: artifacts.mappingCapturedAt ?? null,
            }
          : {
              captured: false as const,
              items: [],
              capturedAt: null,
            },
        markingPrompts: promptsCaptured
          ? {
              captured: true as const,
              items: artifacts.markingPrompts!,
              capturedAt: artifacts.promptsCapturedAt ?? null,
              reason: null,
            }
          : {
              captured: false as const,
              items: [],
              capturedAt: null,
              reason: promptsReason,
            },
      },
      studentReport: submission.studentReport,
    };
  }

  async getWorksheetPdfFile(worksheetId: string): Promise<AdminReviewFilePayload> {
    const draft = await this.prisma.worksheetDraft.findUnique({
      where: { id: worksheetId },
      include: {
        questions: { orderBy: { position: 'asc' } },
        classRoom: {
          select: { teacher: { select: { email: true } } },
        },
      },
    });
    if (!draft) throw new NotFoundException('Worksheet not found');
    if (this.isDenied(draft.classRoom.teacher?.email)) {
      throw new NotFoundException('Worksheet not found');
    }
    const buffer = await this.worksheetPdf.buildWorksheetPdf(draft, { includeAnswerKey: false });
    return {
      buffer,
      contentType: 'application/pdf',
      fileName: `worksheet-${draft.id}.pdf`,
    };
  }

  async getWorksheetUploadFile(worksheetId: string): Promise<AdminReviewFilePayload> {
    const draft = await this.prisma.worksheetDraft.findUnique({
      where: { id: worksheetId },
      select: {
        id: true,
        uploadedFileUrl: true,
        uploadedFileName: true,
        classRoom: { select: { teacher: { select: { email: true } } } },
      },
    });
    if (!draft?.uploadedFileUrl) throw new NotFoundException('Worksheet file not found');
    if (this.isDenied(draft.classRoom.teacher?.email)) {
      throw new NotFoundException('Worksheet file not found');
    }
    const file = await this.storage.read(draft.uploadedFileUrl);
    return {
      buffer: file.buffer,
      contentType: file.contentType ?? 'application/pdf',
      fileName: draft.uploadedFileName ?? 'worksheet.pdf',
    };
  }

  async getSubmissionCopyFile(submissionId: string, copyId: string): Promise<AdminReviewFilePayload> {
    const copy = await this.prisma.studentAnswerCopy.findFirst({
      where: { id: copyId, submissionId },
      include: {
        submission: {
          select: {
            student: { select: { email: true } },
            assignment: {
              select: {
                classRoom: { select: { teacher: { select: { email: true } } } },
              },
            },
          },
        },
      },
    });
    if (!copy) throw new NotFoundException('File not found');
    if (
      this.isDenied(copy.submission?.student.email) ||
      this.isDenied(copy.submission?.assignment.classRoom.teacher?.email)
    ) {
      throw new NotFoundException('File not found');
    }
    const reference = copy.blobKey ?? copy.fileUrl;
    if (!reference) throw new NotFoundException('File not found');
    const file = await this.storage.read(reference);
    return {
      buffer: file.buffer,
      contentType: file.contentType ?? copy.mimeType ?? 'application/octet-stream',
      fileName: copy.fileName ?? 'answer',
    };
  }

  private async requireAccessibleClass(classId: string) {
    const classRoom = await this.prisma.teacherClass.findUnique({
      where: { id: classId },
      select: {
        id: true,
        name: true,
        teacher: { select: { id: true, name: true, email: true } },
      },
    });
    if (!classRoom) throw new NotFoundException('Class not found');
    if (this.isDenied(classRoom.teacher?.email)) throw new NotFoundException('Class not found');
    return classRoom;
  }
}
