import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { randomUUID } from 'crypto';
import {
  AnswerCopyKind,
  AssignmentGradingStatus,
  AssignmentKind,
  AssignmentStatus,
  AssignmentSubmissionStatus,
  ClassEnrollmentStatus,
  GradeLevel,
  KnowledgeSourceKind,
  KnowledgeSourceScope,
  LessonPlanBlockKind,
  LessonPlanStatus,
  Prisma,
  UserRole,
  WorksheetDraftStatus,
  WorksheetQuestionKind,
  WorksheetSourceKind,
} from '@prisma/client';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { AiService } from '../../infrastructure/ai/ai.service';
import { StorageService } from '../../infrastructure/storage/storage.service';
import { MathHelperService } from '../math-helper/math-helper.service';
import { assertSubjectForGrade, correctorSubject } from '../../common/subject';
import { CreateClassDto } from './dto/create-class.dto';
import { CreateKnowledgeItemDto } from './dto/create-knowledge-item.dto';
import { CreateAssignmentDto } from './dto/create-assignment.dto';
import { GradeSubmissionDto } from './dto/grade-submission.dto';
import { AddStudentDto, UpdateJoinCodeDto } from './dto/manage-student.dto';
import { CreateAnnouncementDto } from './dto/create-announcement.dto';
import { CreateWorksheetDto, CustomSelectWorksheetDto, GenerateWorksheetDto, QuickGenerateWorksheetDto, UpdateWorksheetDto, UpdateWorksheetQuestionMarksDto, WorksheetQuestionInputDto } from './dto/create-worksheet.dto';
import {
  CreateLessonPlanDto,
  GenerateLessonPlanDto,
  LessonPlanBlockInputDto,
  UpdateLessonPlanDto,
} from './dto/create-lesson-plan.dto';
import { KbQuestionRepository } from '../kb/kb-question.repository';
import { KbQuickCanonicalRepository } from '../kb/kb-quick-canonical.repository';
import type { KbChapterSelection } from '../kb/kb.types';
import {
  buildQuickWorksheetTitle,
  normalizeQuestionOptionsForStorage,
  parseWorksheetQuestionOptions,
  resolveStudentAssignmentQuestions,
} from './worksheet-question-options';
import { QuickWorksheetPlanner } from './quick-worksheet/quick-worksheet.planner';
import { newClassQuestionUsageRows } from './quick-worksheet/usage-policy';
import { primarySelections } from './quick-worksheet/chapter-pool';
import {
  assertLocalDumpAllowed,
  countDumpTypes,
  emptyDumpTypeCounts,
  isLocalDumpAllowed,
  LOCAL_DUMP_PRODUCTION_MESSAGE,
  NO_SIMPLE_MODE_CHAPTER_MESSAGE,
} from './quick-worksheet/dump-all-new-ingest';
import type { QuickSectionQuestionType } from './quick-worksheet/types';
import {
  buildCustomSelectWorksheet,
  emptyCustomSelectSectionCounts,
  mapCustomSelectQuestionKind,
  resolveCustomSelectMarks,
} from './custom-select/custom-select';
import { kbQuestionLatexFailed, gateKbQuestionRow } from './latex-render-gate';
import { conceptCodesForSelection } from './custom-select/concept-labels';
import {
  catalogMathChapterCode,
  ontologyConceptsToOptions,
  parseBookChapterNumber,
  parseCurriculumGrade,
  parseOntologySubject,
  pickOntologyChapterCode,
} from './custom-select/ontology-chapter-lookup';
import {
  classifyKbRowToSectionType,
  rankBrowseCandidates,
  browseSourcePriorityByDocument,
} from './quick-worksheet/candidate-ranker';
import { kbFiguresToWorksheetMeta } from '../kb/kb-figures';
import type { KbQuestionRow } from '../kb/kb.types';
import { WorksheetPdfService } from './worksheet-pdf.service';
import { WorksheetExtractService, type CorrectorQuestionSetupResult, CORRECTOR_OFFLINE_MESSAGE } from './worksheet-extract.service';
import { WorksheetAiEditService } from './worksheet-ai-edit.service';
import { WorksheetAiEditDto } from './dto/worksheet-ai-edit.dto';
import {
  buildPdfOrderWorksheetSections,
  summarizeExtractedSections,
} from './worksheet-section-builder';
import { AssignmentGradingQueueService } from '../assignment-grading/assignment-grading-queue.service';
import { CorrectorService } from '../assignment-grading/corrector.service';
import { LearningCaptureOrchestrator } from '../memory/learning-capture.orchestrator';
import { wrapAnswerCopyMetadata } from '../memory/memory-capture.util';
import { versionedPayload } from '../memory/memory-payload.util';
import { extractGradingError, sanitizeGradingErrorForStudent } from '../assignment-grading/grading-error.util';
import { parseGradingProgress } from '../assignment-grading/grading-progress.util';
import {
  buildGradingSetupFromWorksheetQuestions,
  collectDiagramImageUrls,
  collectReadyDiagramCaption,
  stripDiagramCaptionFromPrompt,
} from '../assignment-grading/grading-setup.mapper';
import { buildHomeworkStructuredAnswers } from '../assignment-grading/homework-ui-answers';
import {
  buildRichStudentReportFromGrades,
  formatGradingSummaryBrief,
  type GradingSummary,
  type StudentGradingReport,
} from '../assignment-grading/grading-summary.builder';
import { PublishWorksheetDto } from './dto/publish-worksheet.dto';
import { defaultMarksForQuestionKind } from './worksheet-marks.util';
import { CASE_STUDY_MAX_SUBPARTS, parseCaseStudySubQuestions } from './case-study-parts.util';
import { resolveQuickCaseStudyPersist } from './quick-case-study-persist';
import { isQuickGenerateWorksheet, suggestedMarksForPublish } from './worksheet-publish.util';
import {
  applyAttachQuestionDiagram,
  applyRemoveQuestionDiagram,
  applyUploadQuestionDiagram,
  uniqueWorksheetDiagrams,
} from './worksheet-diagram-meta';
import {
  buildLearningReflection,
  resolveTopic,
  topicsMatch,
  type PriorSubmissionSnapshot,
} from './learning-reflection.builder';
import { HinglishFeedbackService } from '../assignment-grading/hinglish-feedback.service';

const MAX_QUICK_WORKSHEET_ITEMS = 50;

type Requester = {
  id: string;
  role: UserRole;
  tenantId: string | null;
  name: string;
};

@Injectable()
export class TeacherClassroomService {
  private readonly logger = new Logger(TeacherClassroomService.name);
  private readonly answerCopySelect = {
    id: true,
    kind: true,
    fileUrl: true,
    fileName: true,
    mimeType: true,
    textContent: true,
    ocrText: true,
    pageCount: true,
    createdAt: true,
  } as const;

  constructor(
    private readonly prisma: PrismaService,
    private readonly kbRepo: KbQuestionRepository,
    private readonly kbQuickCanonical: KbQuickCanonicalRepository,
    private readonly quickPlanner: QuickWorksheetPlanner,
    private readonly worksheetPdf: WorksheetPdfService,
    private readonly worksheetExtract: WorksheetExtractService,
    private readonly worksheetAiEdit: WorksheetAiEditService,
    private readonly ai?: AiService,
    private readonly storage?: StorageService,
    private readonly mathHelper?: MathHelperService,
    private readonly gradingQueue?: AssignmentGradingQueueService,
    private readonly corrector?: CorrectorService,
    private readonly learningCapture?: LearningCaptureOrchestrator,
    private readonly hinglishFeedback?: HinglishFeedbackService,
  ) {}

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
            announcements: true,
          },
        },
        assignments: {
          select: {
            status: true,
            submissions: {
              where: { status: AssignmentSubmissionStatus.SUBMITTED },
              select: { id: true },
            },
          },
        },
        enrollments: {
          where: { status: ClassEnrollmentStatus.ACTIVE },
          select: { studentId: true },
        },
      },
    });

    return Promise.all(classes.map(async (classRoom) => {
      const studentIds = classRoom.enrollments.map((row) => row.studentId);
      const weakConceptCount = studentIds.length
        ? await this.prisma.masteryTrajectory.count({
            where: {
              userId: { in: studentIds },
              masteryScore: { lt: 60 },
            },
          })
        : 0;
      const veryWeakConceptCount = studentIds.length
        ? await this.prisma.masteryTrajectory.count({
            where: {
              userId: { in: studentIds },
              masteryScore: { lt: 35 },
            },
          })
        : 0;

      return this.toClassRow({
        ...classRoom,
        _count: classRoom._count,
        activeHomeworkCount: classRoom.assignments.filter((assignment) => assignment.status === AssignmentStatus.PUBLISHED).length,
        pendingSubmissionsCount: classRoom.assignments.reduce((sum, assignment) => sum + assignment.submissions.length, 0),
        weakConceptCount,
        veryWeakConceptCount,
        announcementCount: classRoom._count.announcements,
      });
    }));
  }

  async createClass(userId: string, dto: CreateClassDto) {
    const requester = await this.getRequester(userId);
    this.assertTeacherOrAdmin(requester);
    let subject: string;
    try {
      subject = assertSubjectForGrade(dto.subject, dto.gradeLevel);
    } catch (error) {
      throw new BadRequestException(error instanceof Error ? error.message : 'Invalid subject');
    }
    try {
      const joinCode = await this.generateUniqueJoinCode(subject);
      const classRoom = await this.prisma.teacherClass.create({
        data: {
          teacherId: userId,
          tenantId: requester.tenantId,
          name: dto.name,
          subject,
          gradeLevel: dto.gradeLevel,
          section: dto.section,
          currentChapter: dto.currentChapter,
          currentTopic: dto.currentTopic ?? dto.currentChapter,
          syllabusProgress: dto.syllabusProgress,
          description: dto.description,
          joinCode,
        },
        include: {
          _count: {
            select: {
              assignments: true,
              enrollments: { where: { status: ClassEnrollmentStatus.ACTIVE } },
              announcements: true,
            },
          },
        },
      });
      return this.toClassRow({
        ...classRoom,
        activeHomeworkCount: 0,
        pendingSubmissionsCount: 0,
        weakConceptCount: 0,
        veryWeakConceptCount: 0,
        announcementCount: classRoom._count.announcements,
      });
    } catch (error) {
      this.logger.error(
        `createClass failed user=${userId} tenant=${requester.tenantId ?? 'solo'} role=${requester.role} name=${dto.name.slice(0, 80)}`,
        error instanceof Error ? error.stack : undefined,
      );
      throw error;
    }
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
            announcements: true,
          },
        },
        assignments: {
          select: {
            status: true,
            submissions: {
              where: { status: AssignmentSubmissionStatus.SUBMITTED },
              select: { id: true },
            },
          },
        },
        enrollments: {
          where: { status: ClassEnrollmentStatus.ACTIVE },
          select: { studentId: true },
        },
      },
    });
    const studentIds = counts.enrollments.map((row) => row.studentId);
    const weakConceptCount = studentIds.length
      ? await this.prisma.masteryTrajectory.count({
          where: {
            userId: { in: studentIds },
            masteryScore: { lt: 60 },
          },
        })
      : 0;
    const veryWeakConceptCount = studentIds.length
      ? await this.prisma.masteryTrajectory.count({
          where: {
            userId: { in: studentIds },
            masteryScore: { lt: 35 },
          },
        })
      : 0;
    return this.toClassRow({
      ...classRoom,
      _count: counts._count,
      activeHomeworkCount: counts.assignments.filter((assignment) => assignment.status === AssignmentStatus.PUBLISHED).length,
      pendingSubmissionsCount: counts.assignments.reduce((sum, assignment) => sum + assignment.submissions.length, 0),
      weakConceptCount,
      veryWeakConceptCount,
      announcementCount: counts._count.announcements,
    });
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

  async listWorksheets(userId: string, classId: string) {
    await this.getAccessibleClass(userId, classId);
    const worksheets = await this.prisma.worksheetDraft.findMany({
      where: { classId },
      orderBy: { updatedAt: 'desc' },
      include: {
        questions: { orderBy: { position: 'asc' } },
        publishedAssignments: {
          select: { id: true, title: true, status: true, dueAt: true, publishedAt: true },
          orderBy: { createdAt: 'desc' },
        },
      },
    });
    return worksheets;
  }

  async createWorksheet(userId: string, classId: string, dto: CreateWorksheetDto) {
    const classRoom = await this.getAccessibleClass(userId, classId);
    return this.prisma.worksheetDraft.create({
      data: {
        tenantId: classRoom.tenantId,
        classId,
        teacherId: userId,
        title: dto.title,
        sourceKind: dto.sourceKind,
        subject: dto.subject ?? classRoom.subject,
        gradeLevel: dto.gradeLevel ?? classRoom.gradeLevel,
        bookLabel: dto.bookLabel,
        chapterLabel: dto.chapterLabel,
        exerciseLabel: dto.exerciseLabel,
        instructions: dto.instructions,
        status: dto.status ?? WorksheetDraftStatus.DRAFT,
        publishedAt: dto.status === WorksheetDraftStatus.PUBLISHED ? new Date() : undefined,
        metadata: this.jsonValue(dto.metadata),
        questions: dto.questions?.length
          ? {
              create: this.normalizeWorksheetQuestions(dto.questions).map((question) =>
                this.worksheetQuestionWriteData(question),
              ),
            }
          : undefined,
      },
      include: {
        questions: { orderBy: { position: 'asc' } },
        publishedAssignments: {
          select: { id: true, title: true, status: true, dueAt: true, publishedAt: true },
          orderBy: { createdAt: 'desc' },
        },
      },
    });
  }

  async updateWorksheet(userId: string, classId: string, worksheetId: string, dto: UpdateWorksheetDto) {
    await this.getAccessibleWorksheet(userId, classId, worksheetId);
    return this.prisma.$transaction(async (tx) => {
      if (dto.questions) {
        await this.syncWorksheetQuestions(tx, worksheetId, dto.questions);
      }
      return tx.worksheetDraft.update({
        where: { id: worksheetId },
        data: {
          title: dto.title,
          sourceKind: dto.sourceKind,
          subject: dto.subject,
          gradeLevel: dto.gradeLevel === undefined ? undefined : dto.gradeLevel,
          bookLabel: dto.bookLabel === undefined ? undefined : dto.bookLabel,
          chapterLabel: dto.chapterLabel === undefined ? undefined : dto.chapterLabel,
          exerciseLabel: dto.exerciseLabel === undefined ? undefined : dto.exerciseLabel,
          instructions: dto.instructions === undefined ? undefined : dto.instructions,
          status: dto.status,
          publishedAt: dto.status === WorksheetDraftStatus.PUBLISHED ? new Date() : dto.status === WorksheetDraftStatus.ARCHIVED ? null : undefined,
          metadata: this.jsonValue(dto.metadata),
        },
        include: {
          questions: { orderBy: { position: 'asc' } },
          publishedAssignments: {
            select: { id: true, title: true, status: true, dueAt: true, publishedAt: true },
            orderBy: { createdAt: 'desc' },
          },
        },
      });
    }).then(async (updated) => {
      await this.refreshPublishedGradingSetups(userId, classId, worksheetId);
      return updated;
    });
  }

  async updateWorksheetQuestionMarks(
    userId: string,
    classId: string,
    worksheetId: string,
    questionId: string,
    marks: number,
  ) {
    const worksheet = await this.getAccessibleWorksheet(userId, classId, worksheetId);
    const question = worksheet.questions.find((item) => item.id === questionId);
    if (!question) throw new NotFoundException('Question not found');
    return this.prisma.worksheetQuestion.update({
      where: { id: question.id },
      data: { marks },
    });
  }

  async generateWorksheet(userId: string, classId: string, dto: GenerateWorksheetDto) {
    const classRoom = await this.getAccessibleClass(userId, classId);
    const hints = await this.loadWorksheetHints(classRoom, dto);
    const draft = await this.generateWorksheetDraft(classRoom, userId, dto, hints);
    return this.prisma.worksheetDraft.create({
      data: {
        tenantId: classRoom.tenantId,
        classId,
        teacherId: userId,
        title: draft.title,
        sourceKind: draft.sourceKind,
        subject: draft.subject,
        gradeLevel: draft.gradeLevel,
        bookLabel: draft.bookLabel,
        chapterLabel: draft.chapterLabel,
        exerciseLabel: draft.exerciseLabel,
        instructions: draft.instructions,
        status: WorksheetDraftStatus.READY,
        metadata: this.jsonValue(draft.metadata),
        questions: draft.questions.length ? { create: draft.questions } : undefined,
      },
      include: {
        questions: { orderBy: { position: 'asc' } },
        publishedAssignments: {
          select: { id: true, title: true, status: true, dueAt: true, publishedAt: true },
          orderBy: { createdAt: 'desc' },
        },
      },
    });
  }

  async listKbLibrary(userId: string, classId: string, classLevel?: string, subject?: string) {
    await this.getAccessibleClass(userId, classId);
    return this.kbRepo.fetchLibraryBooks(classLevel, subject);
  }

  async listKbChapters(
    userId: string,
    classId: string,
    query: { documentId?: string; classLevel?: string; subject?: string },
  ) {
    await this.getAccessibleClass(userId, classId);
    if (query.classLevel?.trim() && query.subject?.trim()) {
      const canonical = await this.kbQuickCanonical.fetchCanonicalChaptersForQuickGenerate(
        query.classLevel,
        query.subject,
      );
      if (canonical.length) {
        return canonical;
      }
      return this.kbRepo.fetchChaptersForClassSubject(query.classLevel, query.subject);
    }
    if (query.documentId?.trim()) {
      return this.kbRepo.fetchChapters(query.documentId);
    }
    throw new BadRequestException('classLevel and subject, or documentId is required');
  }

  async listKbConcepts(
    userId: string,
    classId: string,
    query: {
      classLevel?: string;
      subject?: string;
      canonicalChapterId?: string;
      documentId?: string;
      chapterNumber?: string;
    },
  ) {
    await this.getAccessibleClass(userId, classId);
    const classLevel = query.classLevel?.trim();
    const subject = query.subject?.trim();
    if (!classLevel || !subject) {
      throw new BadRequestException('classLevel and subject are required.');
    }
    if (!query.canonicalChapterId?.trim() && !(query.documentId?.trim() && query.chapterNumber)) {
      throw new BadRequestException('Select a chapter to browse questions.');
    }

    const chapterCode = await this.resolveOntologyChapterCode({
      classLevel,
      subject,
      canonicalChapterId: query.canonicalChapterId,
      chapterNumber: query.chapterNumber,
    });
    if (!chapterCode) return { items: [] };

    const concepts = await this.prisma.ontologyConcept.findMany({
      where: { chapterCode, status: 'active' },
      select: { conceptCode: true, conceptId: true, conceptName: true },
      orderBy: { importanceWeight: 'desc' },
    });
    return { items: ontologyConceptsToOptions(concepts) };
  }

  async listKbQuestions(
    userId: string,
    classId: string,
    query: {
      classLevel?: string;
      subject?: string;
      canonicalChapterId?: string;
      documentId?: string;
      chapterNumber?: string;
      questionType?: string;
      concept?: string;
      offset?: string;
      limit?: string;
    },
  ) {
    await this.getAccessibleClass(userId, classId);
    const questionType = query.questionType?.trim() as QuickSectionQuestionType | undefined;
    if (
      !questionType ||
      !['mcq', 'very_short', 'short', 'long', 'case_study'].includes(questionType)
    ) {
      throw new BadRequestException('questionType must be mcq, very_short, short, long, or case_study.');
    }

    const { chapterSelections } = await this.resolveCustomSelectBrowseChapter(query);
    const rankRows = await this.kbRepo.fetchBrowseRankRows(chapterSelections);
    const concept = query.concept?.trim();
    const classified = rankRows.flatMap((row) => {
      const sectionType = classifyKbRowToSectionType(row);
      return sectionType ? [{ ...row, sectionType }] : [];
    });
    let scoped = classified;
    if (concept) {
      const matchingCodes = await this.ontologyConceptCodesForFilter(concept);
      scoped = matchingCodes.size
        ? classified.filter((row) => matchingCodes.has((row.primaryConcept ?? '').trim()))
        : [];
    }

    const hydratedAll = scoped.length
      ? await this.kbRepo.fetchQuestionsByIds(scoped.map((row) => row.id))
      : [];
    const rowById = new Map(hydratedAll.map((row) => [row.id, row]));
    const renderable = scoped.filter((row) => {
      const full = rowById.get(row.id);
      return Boolean(full && !kbQuestionLatexFailed(full));
    });

    const sectionCounts = emptyCustomSelectSectionCounts();
    for (const row of renderable) {
      sectionCounts[row.sectionType] += 1;
    }

    const usageRows = await this.prisma.worksheetQuestionUsage.findMany({
      where: { classId },
      select: { questionId: true, usedAt: true },
      orderBy: { usedAt: 'desc' },
    });
    const lastUsedAtById = new Map<string, Date>();
    for (const row of usageRows) {
      if (!lastUsedAtById.has(row.questionId)) lastUsedAtById.set(row.questionId, row.usedAt);
    }
    const usedIds = new Set(lastUsedAtById.keys());
    const sourceByDocument = browseSourcePriorityByDocument(chapterSelections);

    const ranked = rankBrowseCandidates(
      renderable.filter((row) => row.sectionType === questionType),
      usedIds,
      sourceByDocument,
    );
    const offset = Math.max(0, Number.parseInt(query.offset ?? '0', 10) || 0);
    const limit = Math.min(50, Math.max(1, Number.parseInt(query.limit ?? '20', 10) || 20));
    const page = ranked.slice(offset, offset + limit);

    return {
      items: page.flatMap((rankRow) => {
        const row = rowById.get(rankRow.id);
        if (!row) return [];
        const lastUsedAt = lastUsedAtById.get(rankRow.id) ?? null;
        const gated = gateKbQuestionRow(row);
        if (gated.failed) return [];
        return [this.mapKbBrowseQuestion({
          ...row,
          body: gated.body,
          options: gated.options ?? row.options,
          casePassage: gated.casePassage,
          subQuestions: gated.subQuestions,
        }, {
          questionType: rankRow.sectionType,
          usedInClass: usedIds.has(rankRow.id),
          lastUsedAt,
          figures: kbFiguresToWorksheetMeta(row),
        })];
      }),
      total: ranked.length,
      offset,
      limit,
      sectionCounts,
    };
  }

  async customSelectWorksheet(userId: string, classId: string, dto: CustomSelectWorksheetDto) {
    const classRoom = await this.getAccessibleClass(userId, classId);
    const orderedIds = [...new Set(dto.questionIds.map((id) => id.trim()).filter(Boolean))];
    if (!orderedIds.length) {
      throw new BadRequestException('Select at least one question.');
    }

    const rows = await this.kbRepo.fetchQuestionsByIds(orderedIds);
    const rowsById = new Map(rows.map((row) => [row.id, row]));
    const missing = orderedIds.filter((id) => !rowsById.has(id));
    if (missing.length) {
      throw new BadRequestException('One or more selected questions are no longer available.');
    }

    const marksByType = resolveCustomSelectMarks(dto.marksByType);
    const title =
      dto.title?.trim()
      || buildQuickWorksheetTitle(dto.chapterSelections ?? [])
      || `Class ${dto.classLevel ?? ''} ${dto.subject ?? classRoom.subject} Worksheet`.trim();
    const planned = buildCustomSelectWorksheet({
      rowsById,
      orderedIds,
      marksByType,
      title,
    });
    if (!planned.summary.itemCount) {
      throw new BadRequestException('None of the selected questions can be added to a worksheet.');
    }

    const gradeLevel =
      this.parseClassLevelToGradeLevel(dto.classLevel ?? '') ?? classRoom.gradeLevel;
    const chapterLabel = (dto.chapterSelections ?? [])
      .map((selection) => selection.chapterNumber)
      .filter((value): value is number => Number.isFinite(value))
      .map((chapterNumber) => `Ch ${chapterNumber}`)
      .join(', ') || null;

    const questions = planned.sections.flatMap((section) =>
      section.questions.flatMap((question) => {
        const kind = mapCustomSelectQuestionKind(question.questionType);
        const normalized = normalizeQuestionOptionsForStorage(
          question.options,
          question.prompt,
          question.questionType,
          kind,
        );
        const caseStudy = resolveQuickCaseStudyPersist({
          questionType: question.questionType,
          body: question.prompt,
          casePassage: question.casePassage,
          subQuestions: question.subQuestions,
        });
        const trimmedSubQuestions = caseStudy.split
          ? caseStudy.trimmedSubQuestions
          : question.subQuestions;

        const gated = gateKbQuestionRow({
          body: caseStudy.split ? caseStudy.prompt : normalized.prompt,
          options: normalized.options?.choices ?? question.options,
          casePassage: caseStudy.split ? caseStudy.passage : question.casePassage,
          subQuestions: trimmedSubQuestions,
        });
        if (gated.failed) return [];
        const persistOptions = gated.options?.length
          ? { choices: gated.options }
          : normalized.options;

        return [{
          position: question.position,
          kind,
          questionRef: question.kbQuestionId,
          prompt: gated.body,
          answer: question.answer,
          marks: question.marks,
          options: this.jsonValue(persistOptions),
          solution: this.jsonValue(gated.subQuestions),
          sourceLabel: 'KB',
          metadata: this.jsonValue({
            mode: 'custom-select',
            sectionId: section.id,
            sectionLabel: section.label,
            questionType: question.questionType,
            primaryConcept: question.primaryConcept,
            bloomLevel: question.bloomLevel,
            difficulty: question.difficulty,
            chapterNumber: question.chapterNumber,
            ...question.metadata,
            ...(caseStudy.split
              ? { passage: gated.casePassage, subQuestions: gated.subQuestions }
              : {}),
          }),
        }];
      }),
    );

    if (!questions.length) {
      throw new BadRequestException('None of the selected questions can be added to a worksheet.');
    }

    return this.prisma.$transaction(async (tx) => {
      return tx.worksheetDraft.create({
        data: {
          tenantId: classRoom.tenantId,
          classId,
          teacherId: userId,
          title: planned.title,
          sourceKind: WorksheetSourceKind.NCERT,
          subject: dto.subject ?? classRoom.subject,
          gradeLevel,
          bookLabel: null,
          chapterLabel,
          exerciseLabel: null,
          instructions: `Complete all sections. Total marks: ${planned.summary.totalPoints}.`,
          status: WorksheetDraftStatus.READY,
          metadata: this.jsonValue({
            mode: 'custom-select',
            classLevel: dto.classLevel,
            chapterSelections: dto.chapterSelections ?? [],
            summary: planned.summary,
            sections: planned.sections.map((section) => ({
              id: section.id,
              label: section.label,
              questionType: section.questionType,
              marksPerQuestion: section.marksPerQuestion,
              sectionPoints: section.sectionPoints,
            })),
          }),
          questions: questions.length ? { create: questions } : undefined,
        },
        include: {
          questions: { orderBy: { position: 'asc' } },
          publishedAssignments: {
            select: { id: true, title: true, status: true, dueAt: true, publishedAt: true },
            orderBy: { createdAt: 'desc' },
          },
        },
      });
    });
  }

  private mapKbBrowseQuestion(
    row: Pick<KbQuestionRow, 'id' | 'documentId' | 'chapterNumber' | 'body' | 'answer' | 'options' | 'subQuestions' | 'casePassage' | 'difficulty' | 'bloomLevel'> & { body?: string },
    extras: {
      questionType: QuickSectionQuestionType;
      usedInClass: boolean;
      lastUsedAt: Date | null;
      figures: ReturnType<typeof kbFiguresToWorksheetMeta>;
    },
  ) {
    return {
      id: row.id,
      documentId: row.documentId,
      chapterNumber: row.chapterNumber,
      questionType: extras.questionType,
      body: row.body ?? '',
      answer: row.answer ?? null,
      options: row.options ?? null,
      subQuestions: 'subQuestions' in row ? row.subQuestions : null,
      casePassage: 'casePassage' in row ? row.casePassage ?? null : null,
      difficulty: row.difficulty,
      bloomLevel: row.bloomLevel,
      diagrams: extras.figures.diagrams,
      diagramImageUrls: extras.figures.diagramImageUrls,
      usedInClass: extras.usedInClass,
      lastUsedAt: extras.lastUsedAt ? extras.lastUsedAt.toISOString() : null,
    };
  }

  async listNewIngestTypeCounts(
    userId: string,
    classId: string,
    query: {
      classLevel?: string;
      subject?: string;
      canonicalChapterIds?: string;
      documentId?: string;
      chapterNumber?: string;
    },
  ) {
    await this.getAccessibleClass(userId, classId);
    if (!isLocalDumpAllowed()) {
      throw new BadRequestException(LOCAL_DUMP_PRODUCTION_MESSAGE);
    }
    const canonicalIds = (query.canonicalChapterIds ?? '')
      .split(',')
      .map((value) => value.trim())
      .filter(Boolean);
    const dto = {
      classLevel: query.classLevel ?? '',
      subject: query.subject ?? '',
      difficulty: 'medium' as const,
      sections: [{ id: 'a', label: 'A', questionType: 'mcq' as const, questionCount: 1, marksPerQuestion: 1 }],
      chapterSelections: canonicalIds.length
        ? canonicalIds.map((canonicalChapterId) => ({ canonicalChapterId }))
        : query.documentId?.trim() && query.chapterNumber
          ? [{ documentId: query.documentId.trim(), chapterNumber: Number(query.chapterNumber) }]
          : [],
    };
    if (!dto.chapterSelections.length) {
      return emptyDumpTypeCounts();
    }
    const chapterSelections = await this.resolveQuickChapterSelections(dto);
    const simpleSelections = await this.kbRepo.filterWorksheetSimpleSelections(
      primarySelections(chapterSelections),
    );
    if (!simpleSelections.length) {
      return emptyDumpTypeCounts();
    }
    const rows = await this.kbRepo.fetchDumpQuestionsForSelections(simpleSelections);
    const counts = countDumpTypes(rows);
    return { ...counts, available: true };
  }

  async quickGenerateWorksheet(userId: string, classId: string, dto: QuickGenerateWorksheetDto) {
    const classRoom = await this.getAccessibleClass(userId, classId);
    if (dto.dumpAllNewIngest) {
      try {
        assertLocalDumpAllowed();
      } catch {
        throw new BadRequestException(LOCAL_DUMP_PRODUCTION_MESSAGE);
      }
    }
    if (!dto.sections?.length) {
      throw new BadRequestException('At least one section is required.');
    }
    const itemCount = dto.sections.reduce((sum, section) => sum + section.questionCount, 0);
    if (!dto.dumpAllNewIngest && itemCount > MAX_QUICK_WORKSHEET_ITEMS) {
      throw new BadRequestException(`Quick worksheets are limited to ${MAX_QUICK_WORKSHEET_ITEMS} items.`);
    }
    if (!dto.chapterSelections?.length && !dto.chapterNumbers?.length) {
      throw new BadRequestException('Select at least one chapter.');
    }

    const chapterSelections = await this.resolveQuickChapterSelections(dto);
    if (!chapterSelections.length) {
      throw new BadRequestException('Select at least one chapter.');
    }

    let planned;
    if (dto.dumpAllNewIngest) {
      const simpleSelections = await this.kbRepo.filterWorksheetSimpleSelections(
        primarySelections(chapterSelections),
      );
      if (!simpleSelections.length) {
        throw new BadRequestException(NO_SIMPLE_MODE_CHAPTER_MESSAGE);
      }
      planned = await this.quickPlanner.dumpAllNewIngestWorksheet({
        documentId: dto.documentId ?? simpleSelections[0].documentId,
        classLevel: dto.classLevel,
        subject: dto.subject,
        classSection: dto.classSection,
        chapterNumbers: this.quickCanonicalChapterNumbers(dto, simpleSelections),
        chapterSelections: simpleSelections,
        difficulty: dto.difficulty,
        sections: dto.sections,
        bookTitle: dto.bookTitle,
      });
    } else {
      const [recentUsage, classUsage] = await Promise.all([
        this.prisma.worksheetQuestionUsage.findMany({
          where: {
            classId,
            usedAt: { gte: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000) },
          },
          select: { questionId: true },
        }),
        this.prisma.worksheetQuestionUsage.findMany({
          where: { classId },
          distinct: ['questionId'],
          select: { questionId: true },
        }),
      ]);

      planned = await this.quickPlanner.planQuickWorksheet(
        {
          documentId: dto.documentId ?? chapterSelections[0].documentId,
          classLevel: dto.classLevel,
          subject: dto.subject,
          classSection: dto.classSection,
          chapterNumbers: this.quickCanonicalChapterNumbers(dto, chapterSelections),
          chapterSelections,
          difficulty: dto.difficulty,
          sections: dto.sections,
          bookTitle: dto.bookTitle,
        },
        recentUsage.map((row) => row.questionId),
        classUsage.map((row) => row.questionId),
      );
    }

    const gradeLevel = this.parseClassLevelToGradeLevel(dto.classLevel) ?? classRoom.gradeLevel;
    const chapterLabel = this.formatQuickChapterLabel(dto, chapterSelections);
    const questions = planned.sections.flatMap((section) =>
      section.questions.flatMap((question) => {
        const kind = this.mapQuickQuestionKind(question.questionType as QuickSectionQuestionType);
        const normalized = normalizeQuestionOptionsForStorage(
          question.options,
          question.prompt,
          question.questionType,
          kind,
        );
        const caseStudy = resolveQuickCaseStudyPersist({
          questionType: question.questionType,
          body: question.prompt,
          casePassage: question.casePassage,
          subQuestions: question.subQuestions,
        });
        const trimmedSubQuestions = caseStudy.split
          ? caseStudy.trimmedSubQuestions
          : question.subQuestions;

        const gated = gateKbQuestionRow({
          body: caseStudy.split ? caseStudy.prompt : normalized.prompt,
          options: normalized.options?.choices ?? question.options,
          casePassage: caseStudy.split ? caseStudy.passage : question.casePassage,
          subQuestions: trimmedSubQuestions,
        });
        if (gated.failed) return [];
        const persistOptions = gated.options?.length
          ? { choices: gated.options }
          : normalized.options;

        return [{
          position: question.position,
          kind,
          questionRef: question.kbQuestionId,
          prompt: gated.body,
          answer: question.answer,
          marks: question.marks,
          options: this.jsonValue(persistOptions),
          solution: this.jsonValue(gated.subQuestions),
          sourceLabel: dto.bookTitle ?? 'KB',
          metadata: this.jsonValue({
            mode: 'quick',
            sectionId: section.id,
            sectionLabel: section.label,
            questionType: question.questionType,
            primaryConcept: question.primaryConcept,
            bloomLevel: question.bloomLevel,
            difficulty: question.difficulty,
            chapterNumber: question.chapterNumber,
            ...question.metadata,
            ...(caseStudy.split
              ? { passage: gated.casePassage, subQuestions: gated.subQuestions }
              : {}),
          }),
        }];
      }),
    );

    const worksheet = await this.prisma.$transaction(async (tx) => {
      const created = await tx.worksheetDraft.create({
        data: {
          tenantId: classRoom.tenantId,
          classId,
          teacherId: userId,
          title:
            dto.title?.trim()
            || buildQuickWorksheetTitle(dto.chapterSelections ?? [])
            || planned.title,
          sourceKind: WorksheetSourceKind.NCERT,
          subject: dto.subject ?? classRoom.subject,
          gradeLevel,
          bookLabel: dto.bookTitle ?? null,
          chapterLabel,
          exerciseLabel: dto.classSection ?? null,
          instructions: `Complete all sections. Total marks: ${planned.summary.totalPoints}.`,
          status: WorksheetDraftStatus.READY,
          metadata: this.jsonValue({
            mode: 'quick',
            difficulty: dto.difficulty,
            dumpAllNewIngest: Boolean(dto.dumpAllNewIngest),
            documentId: dto.documentId ?? chapterSelections[0]?.documentId,
            chapterNumbers: this.quickCanonicalChapterNumbers(dto, chapterSelections),
            canonicalChapterIds: dto.chapterSelections
              ?.map((selection) => selection.canonicalChapterId)
              .filter((value): value is string => Boolean(value?.trim())),
            chapterSelections,
            summary: planned.summary,
            sections: planned.sections.map((section) => ({
              id: section.id,
              label: section.label,
              questionType: section.questionType,
              marksPerQuestion: section.marksPerQuestion,
              sectionPoints: section.sectionPoints,
            })),
            coverageReport: planned.coverageReport,
            validation: planned.validation,
          }),
          questions: questions.length ? { create: questions } : undefined,
        },
        include: {
          questions: { orderBy: { position: 'asc' } },
          publishedAssignments: {
            select: { id: true, title: true, status: true, dueAt: true, publishedAt: true },
            orderBy: { createdAt: 'desc' },
          },
        },
      });

      return created;
    });

    return worksheet;
  }

  async getWorksheetPdf(
    userId: string,
    classId: string,
    worksheetId: string,
    includeAnswerKey = false,
  ) {
    const worksheet = await this.getAccessibleWorksheet(userId, classId, worksheetId);
    const full = await this.prisma.worksheetDraft.findUniqueOrThrow({
      where: { id: worksheet.id },
      include: { questions: { orderBy: { position: 'asc' } } },
    });
    return this.worksheetPdf.buildWorksheetPdf(full, { includeAnswerKey });
  }

  async uploadQuestionDiagram(
    userId: string,
    classId: string,
    worksheetId: string,
    questionId: string,
    file: Express.Multer.File | undefined,
    opts: { partIndex?: number; label?: string } = {},
  ) {
    if (!file?.buffer?.length) {
      throw new BadRequestException('Diagram image file is required.');
    }
    const mime = (file.mimetype || '').toLowerCase();
    if (!['image/jpeg', 'image/jpg', 'image/png', 'image/webp'].includes(mime)) {
      throw new BadRequestException('Upload a JPG, PNG, or WEBP image for the diagram.');
    }
    if (!this.storage) {
      throw new ServiceUnavailableException('Diagram upload storage is unavailable.');
    }

    const worksheet = await this.getAccessibleWorksheet(userId, classId, worksheetId);
    const question = await this.prisma.worksheetQuestion.findFirst({
      where: { id: questionId, worksheetDraftId: worksheet.id },
    });
    if (!question) {
      throw new NotFoundException('Question not found');
    }

    const safeName = file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_');
    const blobKey =
      `teacher-classroom/${classId}/worksheets/${worksheetId}/questions/${questionId}/` +
      `diagram-${Date.now()}-${safeName}`;
    const stored = await this.storage.save(file.buffer, blobKey, { contentType: file.mimetype });

    const meta = { ...((question.metadata ?? {}) as Record<string, unknown>) };
    const existingDiagrams = Array.isArray(meta.diagrams)
      ? meta.diagrams.map((raw) => ({ ...((raw ?? {}) as Record<string, unknown>) }))
      : [];
    const { diagrams, diagramImageUrls } = applyUploadQuestionDiagram(
      existingDiagrams,
      stored.url,
      opts,
    );

    meta.diagramImageUrls = diagramImageUrls;
    meta.needsDiagram = false;
    meta.diagramTextStatus = null;
    meta.diagrams = diagrams;

    const updated = await this.prisma.worksheetQuestion.update({
      where: { id: question.id },
      data: { metadata: this.jsonValue(meta) },
    });

    return {
      question: updated,
      diagramImageUrl: stored.url,
      diagramImageUrls,
    };
  }

  async attachQuestionDiagramFromAsset(
    userId: string,
    classId: string,
    worksheetId: string,
    questionId: string,
    opts: { assetId: string; partIndex?: number; label?: string },
  ) {
    const worksheet = await this.getAccessibleWorksheet(userId, classId, worksheetId);
    const question = await this.prisma.worksheetQuestion.findFirst({
      where: { id: questionId, worksheetDraftId: worksheet.id },
    });
    if (!question) throw new NotFoundException('Question not found');

    const draftMeta = (worksheet.metadata ?? {}) as Record<string, unknown>;
    const pageAssets = Array.isArray(draftMeta.pageAssets) ? draftMeta.pageAssets : [];
    const asset = pageAssets.find((raw) => {
      const item = (raw ?? {}) as Record<string, unknown>;
      return String(item.id ?? '') === opts.assetId;
    }) as Record<string, unknown> | undefined;
    const imageUrl =
      typeof asset?.imageUrl === 'string' && asset.imageUrl.trim() ? asset.imageUrl.trim() : '';
    if (!imageUrl) {
      throw new BadRequestException('Page asset not found or has no image.');
    }

    const meta = { ...((question.metadata ?? {}) as Record<string, unknown>) };
    const diagrams = Array.isArray(meta.diagrams)
      ? meta.diagrams.map((raw) => ({ ...((raw ?? {}) as Record<string, unknown>) }))
      : [];
    const diagramImageUrls = Array.isArray(meta.diagramImageUrls)
      ? meta.diagramImageUrls.map(String).filter(Boolean)
      : [];

    const label =
      opts.label?.trim() ||
      (typeof asset?.figLabel === 'string' ? asset.figLabel : null) ||
      (typeof asset?.caption === 'string' ? asset.caption : null) ||
      null;

    const attached = applyAttachQuestionDiagram(diagrams, diagramImageUrls, {
      assetId: opts.assetId,
      imageUrl,
      partIndex: opts.partIndex,
      label,
      lowConfidence: Boolean(asset?.lowConfidence),
    });
    if (!attached.attached) {
      return {
        question,
        diagramImageUrl: imageUrl,
        diagramImageUrls,
      };
    }

    meta.diagramImageUrls = attached.diagramImageUrls;
    meta.needsDiagram = false;
    meta.diagrams = attached.diagrams;
    meta.diagramTextStatus = null;

    const updated = await this.prisma.worksheetQuestion.update({
      where: { id: question.id },
      data: { metadata: this.jsonValue(meta) },
    });

    return {
      question: updated,
      diagramImageUrl: imageUrl,
      diagramImageUrls: attached.diagramImageUrls,
    };
  }

  async removeQuestionDiagram(
    userId: string,
    classId: string,
    worksheetId: string,
    questionId: string,
    opts: { partIndex?: number } = {},
  ) {
    const worksheet = await this.getAccessibleWorksheet(userId, classId, worksheetId);
    const question = await this.prisma.worksheetQuestion.findFirst({
      where: { id: questionId, worksheetDraftId: worksheet.id },
    });
    if (!question) {
      throw new NotFoundException('Question not found');
    }

    const meta = { ...((question.metadata ?? {}) as Record<string, unknown>) };
    const diagrams = Array.isArray(meta.diagrams)
      ? meta.diagrams.map((raw) => ({ ...((raw ?? {}) as Record<string, unknown>) }))
      : [];
    const removed = applyRemoveQuestionDiagram(diagrams, opts);
    meta.diagrams = removed.diagrams;
    meta.diagramImageUrls = removed.diagramImageUrls;

    const updated = await this.prisma.worksheetQuestion.update({
      where: { id: question.id },
      data: { metadata: this.jsonValue(meta) },
    });

    return { question: updated, diagramImageUrls: removed.diagramImageUrls };
  }

  async aiEditWorksheetQuestion(
    userId: string,
    classId: string,
    worksheetId: string,
    questionId: string,
    dto: WorksheetAiEditDto,
  ) {
    const worksheet = await this.getAccessibleWorksheet(userId, classId, worksheetId);
    const full = await this.prisma.worksheetDraft.findUniqueOrThrow({
      where: { id: worksheet.id },
      include: { questions: { orderBy: { position: 'asc' } } },
    });

    const question = full.questions.find((item) => item.id === questionId);
    if (!question) {
      throw new NotFoundException('Question not found');
    }

    const meta = (question.metadata ?? {}) as Record<string, unknown>;
    const questionType = String(meta.questionType ?? (question.kind === 'MCQ' ? 'mcq' : 'short_answer'));
    const options = parseWorksheetQuestionOptions(
      question.options,
      question.prompt,
      questionType,
      question.kind,
    );

    const current = {
      id: question.id,
      body: question.prompt,
      questionType,
      options,
      correctOption: this.resolveCorrectOption(question.answer, options),
      answer: question.answer ?? undefined,
      solutionSteps: this.parseSolutionSteps(question.solution),
      marks: question.marks ?? undefined,
    };

    return this.worksheetAiEdit.suggestEdit({
      current,
      instruction: dto.instruction,
      worksheetTitle: full.title,
      userId,
      subject: full.subject,
    });
  }

  private resolveCorrectOption(
    answer: string | null,
    options?: Array<{ key: string; text: string }>,
  ): string | undefined {
    if (!answer || !options?.length) return undefined;
    const trimmed = answer.trim();
    if (/^[A-D]$/i.test(trimmed)) return trimmed.toUpperCase();
    return options.find((option) => option.text.trim() === trimmed)?.key;
  }

  private parseSolutionSteps(solution: unknown): string[] {
    if (!solution) return [];
    if (typeof solution === 'string') return [solution];
    if (typeof solution === 'object' && solution !== null) {
      const obj = solution as Record<string, unknown>;
      if (Array.isArray(obj.steps)) return obj.steps.map(String).filter(Boolean);
    }
    return [];
  }

  private async saveWorksheetUploadFile(
    classId: string,
    userId: string,
    file: Express.Multer.File,
  ): Promise<{ url: string; fileName: string; mimeType: string | null }> {
    if (!this.storage) {
      throw new ServiceUnavailableException('Worksheet upload storage is unavailable.');
    }
    const safeName = file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_');
    const blobKey = `teacher-classroom/${classId}/worksheets/${userId}/${Date.now()}-${safeName}`;
    const stored = await this.storage.save(file.buffer, blobKey, { contentType: file.mimetype });
    return {
      url: stored.url,
      fileName: file.originalname,
      mimeType: file.mimetype,
    };
  }

  private async createWorksheetDraftFromExtract(
    classRoom: Awaited<ReturnType<TeacherClassroomService['getAccessibleClass']>>,
    userId: string,
    classId: string,
    dto: GenerateWorksheetDto,
    savedUpload: { url: string; fileName: string; mimeType: string | null } | null,
    extractedQuestions: ReturnType<typeof buildPdfOrderWorksheetSections> | null,
    extractionError: string | null,
    setup: CorrectorQuestionSetupResult | null,
    savedUploads: Array<{ url: string; fileName: string; mimeType: string | null }> = [],
  ) {
    const uploads = savedUploads.length
      ? savedUploads
      : savedUpload
        ? [savedUpload]
        : [];
    const primaryUpload = uploads[0] ?? savedUpload;
    const title = dto.title ?? primaryUpload?.fileName ?? `${classRoom.name} worksheet`;
    const sections = extractedQuestions?.sections ?? [];
    const summary = extractedQuestions
      ? summarizeExtractedSections(sections, extractedQuestions.questions.length)
      : null;

    const draftId = randomUUID();
    const pageAssetUrlById = new Map<string, string>();
    if (setup?.pageAssets?.length && this.storage) {
      for (const asset of setup.pageAssets) {
        if (!asset.imageBase64?.trim()) continue;
        try {
          const buffer = Buffer.from(asset.imageBase64, 'base64');
          const ext = (asset.mimeType || 'image/png').includes('jpeg') ? 'jpg' : 'png';
          const blobKey =
            `teacher-classroom/${classId}/worksheets/${draftId}/assets/${asset.id}.${ext}`;
          const stored = await this.storage.save(buffer, blobKey, {
            contentType: asset.mimeType || 'image/png',
          });
          pageAssetUrlById.set(asset.id, stored.url);
        } catch (error) {
          this.logger.warn(
            `Failed to persist page asset ${asset.id}: ${
              error instanceof Error ? error.message : String(error)
            }`,
          );
        }
      }
    }

    const questionRows = extractedQuestions
      ? await Promise.all(
          extractedQuestions.questions.map(async (question, index) => {
          const kind = question.questionType === 'mcq'
            ? WorksheetQuestionKind.MCQ
            : WorksheetQuestionKind.FREE_RESPONSE;
          const caseStudySubs = parseCaseStudySubQuestions(question.subQuestions, {
            maxParts: CASE_STUDY_MAX_SUBPARTS,
          });
          const isCaseStudy =
            question.questionType === 'case_study' && caseStudySubs.length > 0;
          const trimmedSubQuestions = isCaseStudy
            ? caseStudySubs.map((part) => ({
                body: part.body,
                questionNumber: part.questionNumber,
                marks: part.marks ?? null,
                questionType: 'short_answer',
              }))
            : undefined;
          const normalized = normalizeQuestionOptionsForStorage(
            question.options?.length ? { choices: question.options } : null,
            isCaseStudy ? (question.passage ?? question.body) : question.body,
            question.questionType,
            kind,
          );
          const prompt = this.pgText(
            isCaseStudy
              ? ((question.body ?? '').trim() &&
                (question.body ?? '').trim() !== (question.passage ?? '').trim()
                  ? question.body
                  : '')
              : normalized.prompt,
          );

          const diagramImageUrls: string[] = [];
          const diagramsMeta: Array<Record<string, unknown>> = [];

          if (question.diagrams?.length) {
            for (const [partIndex, diagram] of uniqueWorksheetDiagrams(question.diagrams).entries()) {
              let imageUrl =
                (diagram.diagramImageUrl && !diagram.diagramImageUrl.startsWith('asset:')
                  ? diagram.diagramImageUrl
                  : null) ||
                (diagram.assetId ? pageAssetUrlById.get(diagram.assetId) ?? null : null);
              if (!imageUrl && diagram.imageBase64 && this.storage) {
                try {
                  const buffer = Buffer.from(diagram.imageBase64, 'base64');
                  const mime = diagram.mimeType || 'image/png';
                  const ext = mime.includes('jpeg') ? 'jpg' : 'png';
                  const blobKey =
                    `teacher-classroom/${classId}/worksheets/${draftId}/questions/q${index}/` +
                    `diagram-${partIndex}.${ext}`;
                  const stored = await this.storage.save(buffer, blobKey, { contentType: mime });
                  imageUrl = stored.url;
                  if (diagram.assetId) pageAssetUrlById.set(diagram.assetId, stored.url);
                } catch (error) {
                  this.logger.warn(
                    `Failed to persist diagram for Q${index + 1}: ${
                      error instanceof Error ? error.message : String(error)
                    }`,
                  );
                }
              }
              if (imageUrl && diagramImageUrls.includes(imageUrl)) continue;
              if (imageUrl) diagramImageUrls.push(imageUrl);
              diagramsMeta.push({
                label: diagram.label ?? null,
                diagramText: '',
                diagramSvg: null,
                diagramImageUrl: imageUrl,
                diagramVerifyStatus: 'skipped',
                assetId: diagram.assetId ?? null,
                lowConfidence: Boolean(diagram.lowConfidence),
              });
            }
          } else if (question.referenceImages?.length && this.storage) {
            for (const [partIndex, image] of question.referenceImages.entries()) {
              try {
                const buffer = Buffer.from(image.dataBase64, 'base64');
                const mime = image.mimeType || 'image/png';
                const ext = mime.includes('jpeg') ? 'jpg' : 'png';
                const blobKey =
                  `teacher-classroom/${classId}/worksheets/${draftId}/questions/q${index}/` +
                  `diagram-${partIndex}.${ext}`;
                const stored = await this.storage.save(buffer, blobKey, { contentType: mime });
                diagramImageUrls.push(stored.url);
                diagramsMeta.push({
                  label: image.label ?? null,
                  diagramText: '',
                  diagramSvg: null,
                  diagramImageUrl: stored.url,
                  diagramVerifyStatus: 'skipped',
                });
              } catch {
                /* skip broken image */
              }
            }
          }

          this.logger.log(
            `Worksheet extract Q${question.questionNumber ?? index + 1}: ` +
              `diagrams=${diagramsMeta.length} images=${diagramImageUrls.length}`,
          );
          return {
            position: index,
            kind,
            questionRef: null,
            prompt,
            answer: null,
            marks: question.marks ?? null,
            options: this.jsonValue(normalized.options),
            solution: isCaseStudy
              ? this.jsonValue({ subParts: trimmedSubQuestions })
              : Prisma.JsonNull,
            sourceLabel: this.pgText(primaryUpload?.fileName ?? null),
            metadata: this.jsonValue({
              sectionId: question.sectionId,
              questionType: isCaseStudy ? 'case_study' : question.questionType,
              extracted: true,
              extractionConfidence: question.extractionConfidence ?? null,
              originalQuestionNumber:
                question.originalQuestionNumber ?? question.questionNumber ?? null,
              passage: isCaseStudy
                ? (question.passage ?? question.body)
                : (question.passage ?? null),
              subQuestions: isCaseStudy ? trimmedSubQuestions : undefined,
              orBranches: question.orBranches?.length === 2 ? question.orBranches : null,
              validationIssues: question.validationIssues ?? null,
              needsDiagram: false,
              diagramText: null,
              diagramSvg: null,
              diagramImageUrls: diagramImageUrls.length ? diagramImageUrls : null,
              diagramVerifyStatus: null,
              diagrams: diagramsMeta.length ? diagramsMeta : null,
              diagramTextStatus: null,
            }),
          };
        }),
        )
      : extractionError
        ? []
        : this.buildWorksheetQuestionsFallback(dto).map((question, index) => ({
          ...question,
          position: index,
          metadata: this.jsonValue(question.metadata),
        }));

    const pageAssetsMeta = (setup?.pageAssets ?? []).map((asset) => ({
      id: asset.id,
      type: asset.type ?? 'figure',
      page: asset.page ?? 1,
      confidence: asset.confidence ?? 1,
      lowConfidence: Boolean(asset.lowConfidence),
      figLabel: asset.figLabel ?? null,
      caption: asset.caption ?? null,
      imageUrl: pageAssetUrlById.get(asset.id) ?? null,
    }));

    return this.prisma.worksheetDraft.create({
      data: {
        id: draftId,
        tenantId: classRoom.tenantId,
        classId,
        teacherId: userId,
        title: this.pgText(title),
        sourceKind: dto.sourceKind ?? WorksheetSourceKind.TEACHER_UPLOAD,
        subject: dto.subject ?? classRoom.subject,
        gradeLevel: dto.gradeLevel ?? classRoom.gradeLevel,
        bookLabel: this.pgText(dto.bookLabel),
        chapterLabel: this.pgText(dto.chapterLabel),
        exerciseLabel: this.pgText(dto.exerciseLabel),
        instructions: this.pgText(dto.instructions),
        status: extractedQuestions ? WorksheetDraftStatus.READY : WorksheetDraftStatus.DRAFT,
        metadata: this.jsonValue({
          mode: 'upload',
          upload: {
            fileUrl: primaryUpload?.url ?? null,
            fileName: primaryUpload?.fileName ?? null,
            mimeType: primaryUpload?.mimeType ?? null,
            files: uploads.map((file) => ({
              fileUrl: file.url,
              fileName: file.fileName,
              mimeType: file.mimeType,
            })),
          },
          sections,
          summary,
          extractionError,
          questionPaperOcr: setup?.questionPaperOcr ?? null,
          extractionPipeline: setup?.extractionPipeline ?? (setup ? 'layout-v1' : null),
          pageAssets: pageAssetsMeta,
        }),
        uploadedFileUrl: primaryUpload?.url,
        uploadedFileName: this.pgText(primaryUpload?.fileName),
        questions: questionRows.length ? { create: questionRows } : undefined,
      },
      include: {
        questions: { orderBy: { position: 'asc' } },
        publishedAssignments: {
          select: { id: true, title: true, status: true, dueAt: true, publishedAt: true },
          orderBy: { createdAt: 'desc' },
        },
      },
    });
  }

  async *streamWorksheetUploadExtract(
    userId: string,
    classId: string,
    dto: GenerateWorksheetDto,
    files: Express.Multer.File[] = [],
  ): AsyncGenerator<string> {
    const classRoom = await this.getAccessibleClass(userId, classId);
    const uploads = files.filter((file) => file?.buffer?.length && file.mimetype);

    if (!uploads.length) {
      yield `${JSON.stringify({ type: 'error', message: 'Upload file is required.' })}\n`;
      return;
    }

    try {
      await this.worksheetExtract.assertCorrectorHealthy();
    } catch (error) {
      yield `${JSON.stringify({
        type: 'error',
        message: error instanceof Error ? error.message : CORRECTOR_OFFLINE_MESSAGE,
      })}\n`;
      return;
    }

    let savedUploads: Array<{ url: string; fileName: string; mimeType: string | null }>;
    try {
      savedUploads = [];
      for (const file of uploads) {
        savedUploads.push(await this.saveWorksheetUploadFile(classId, userId, file));
      }
    } catch (error) {
      yield `${JSON.stringify({
        type: 'error',
        message: error instanceof Error ? error.message : 'Could not save upload.',
      })}\n`;
      return;
    }

    const savedUpload = savedUploads[0];
    let draftCreated = false;
    let extractionError: string | null = null;

    try {
      for await (const line of this.worksheetExtract.streamExtractFromCorrectorFiles(
        uploads.map((file, index) => ({
          buffer: file.buffer,
          mimeType: file.mimetype,
          fileName: savedUploads[index]?.fileName ?? file.originalname ?? `upload-${index + 1}`,
        })),
        classRoom.subject,
      )) {
        const trimmed = line.trim();
        if (!trimmed) continue;

        let event: Record<string, unknown>;
        try {
          event = JSON.parse(trimmed) as Record<string, unknown>;
        } catch {
          yield line.endsWith('\n') ? line : `${line}\n`;
          continue;
        }

        if (event.type === 'question_setup_result' && !draftCreated) {
          draftCreated = true;
          try {
            const setup = event.data as CorrectorQuestionSetupResult;
            const rawQuestions = this.worksheetExtract.mapCorrectorSetupToExtractedQuestions(setup);
            const extractedQuestions = buildPdfOrderWorksheetSections(rawQuestions);
            const worksheet = await this.createWorksheetDraftFromExtract(
              classRoom,
              userId,
              classId,
              dto,
              savedUpload,
              extractedQuestions,
              null,
              setup,
              savedUploads,
            );
            yield `${JSON.stringify({ type: 'worksheet_draft_result', data: worksheet })}\n`;
          } catch (error) {
            extractionError = error instanceof Error ? error.message : 'Extraction failed';
            yield `${JSON.stringify({ type: 'error', message: extractionError })}\n`;
          }
          continue;
        }

        if (event.type === 'error') {
          extractionError = String(event.message ?? 'Extraction failed');
        }

        if (event.type !== 'question_setup_result') {
          yield line.endsWith('\n') ? line : `${line}\n`;
        }
      }

      if (!draftCreated) {
        extractionError = extractionError ?? 'No extraction result received from corrector.';
        yield `${JSON.stringify({ type: 'error', message: extractionError })}\n`;
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Extraction failed';
      yield `${JSON.stringify({ type: 'error', message })}\n`;
    }
  }

  async uploadWorksheet(
    userId: string,
    classId: string,
    dto: GenerateWorksheetDto,
    files: Express.Multer.File[] = [],
  ) {
    const classRoom = await this.getAccessibleClass(userId, classId);
    const uploads = files.filter((file) => file?.buffer?.length && file.mimetype);
    let savedUploads: Array<{ url: string; fileName: string; mimeType: string | null }> = [];
    if (uploads.length) {
      for (const file of uploads) {
        savedUploads.push(await this.saveWorksheetUploadFile(classId, userId, file));
      }
    }
    const savedUpload = savedUploads[0] ?? null;

    let extractedQuestions: ReturnType<typeof buildPdfOrderWorksheetSections> | null = null;
    let extractionError: string | null = null;
    let setup: CorrectorQuestionSetupResult | null = null;

    if (uploads.length) {
      try {
        const result = await this.worksheetExtract.extractQuestionsFromUploads(
          uploads.map((file, index) => ({
            buffer: file.buffer,
            mimeType: file.mimetype,
            fileName: savedUploads[index]?.fileName ?? file.originalname ?? `upload-${index + 1}`,
          })),
          classRoom.subject,
        );
        setup = result.setup;
        extractedQuestions = buildPdfOrderWorksheetSections(result.questions);
      } catch (error) {
        extractionError = error instanceof Error ? error.message : 'Extraction failed';
        this.logger.warn(`Worksheet upload extraction failed: ${extractionError}`);
        throw new BadRequestException(extractionError);
      }
    }

    return this.createWorksheetDraftFromExtract(
      classRoom,
      userId,
      classId,
      dto,
      savedUpload,
      extractedQuestions,
      extractionError,
      setup,
      savedUploads,
    );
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

  async getWorksheetPublishPrep(userId: string, classId: string, worksheetId: string) {
    const worksheet = await this.getAccessibleWorksheet(userId, classId, worksheetId);
    const questions = worksheet.questions.map((question) => ({
      id: question.id,
      position: question.position,
      questionRef: question.questionRef,
      kind: question.kind,
      prompt: question.prompt,
      marks: question.marks,
      suggestedMarks: suggestedMarksForPublish(worksheet, question),
      hasAnswer: Boolean(question.answer?.trim()),
    }));
    const needsAnswerKey = questions.some((question) => !question.hasAnswer);
    const totalMarks = questions.reduce((sum, question) => sum + question.suggestedMarks, 0);
    return {
      worksheetId: worksheet.id,
      title: this.resolveWorksheetDisplayTitle(worksheet),
      isQuickGenerate: isQuickGenerateWorksheet(worksheet.metadata),
      needsAnswerKey,
      totalMarks,
      questions,
    };
  }

  async publishWorksheetWithMarks(
    userId: string,
    classId: string,
    worksheetId: string,
    dto: PublishWorksheetDto,
  ) {
    const classRoom = await this.getAccessibleClass(userId, classId);
    const worksheet = await this.getAccessibleWorksheet(userId, classId, worksheetId);
    if (!worksheet.questions.length) throw new BadRequestException('Worksheet has no questions');

    const marksByQuestionId = new Map(dto.marks.map((entry) => [entry.worksheetQuestionId, entry.maxMarks]));
    for (const question of worksheet.questions) {
      if (!marksByQuestionId.has(question.id)) {
        throw new BadRequestException(`Missing marks for question ${question.position + 1}`);
      }
    }

    const classLevel = this.gradeLevelToNumber(classRoom.gradeLevel) ?? null;
    const packSubject = correctorSubject(classRoom.subject);
    const gradingSetupPreview = buildGradingSetupFromWorksheetQuestions(
      worksheet.questions,
      marksByQuestionId,
      classLevel,
      packSubject,
    );
    if (!gradingSetupPreview.questions.length) {
      throw new BadRequestException('Grading setup has no questions');
    }
    if (this.corrector) {
      try {
        await this.corrector.health();
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        throw new ServiceUnavailableException(
          `AI grading service is not running on port 8030. Start it with \`docker compose up -d corrector\`, then retry. (${message})`,
        );
      }
    }

    const instructions = this.buildAssignmentInstructionsFromWorksheet(worksheet, dto.note);
    const metadata = this.readUploadMetadata(worksheet.metadata);
    const students = await this.prisma.classEnrollment.findMany({
      where: { classId, status: ClassEnrollmentStatus.ACTIVE },
      select: { studentId: true },
    });

    const assignment = await this.prisma.$transaction(async (tx) => {
      for (const question of worksheet.questions) {
        const maxMarks = marksByQuestionId.get(question.id)!;
        const meta = (question.metadata ?? {}) as Record<string, unknown>;
        const questionType = meta.questionType ? String(meta.questionType) : undefined;
        const normalized = normalizeQuestionOptionsForStorage(
          question.options,
          question.prompt,
          questionType,
          question.kind,
        );
        await tx.worksheetQuestion.update({
          where: { id: question.id },
          data: {
            marks: maxMarks,
            prompt: normalized.prompt,
            options: this.jsonValue(normalized.options),
          },
        });
        question.marks = maxMarks;
        question.prompt = normalized.prompt;
        question.options = normalized.options;
      }

      const gradingSetup = buildGradingSetupFromWorksheetQuestions(
        worksheet.questions,
        marksByQuestionId,
        classLevel,
        packSubject,
      );
      const totalMarks = worksheet.questions.reduce((sum, question) => sum + (question.marks ?? 0), 0);
      const publishedAt = new Date();
      const assignmentData = {
        tenantId: classRoom.tenantId,
        classId,
        createdById: userId,
        worksheetDraftId: worksheet.id,
        title: worksheet.title,
        instructions,
        kind:
          metadata.fileUrl && worksheet.questions.length
            ? AssignmentKind.MIXED
            : metadata.fileUrl
              ? AssignmentKind.PDF
              : AssignmentKind.TEXT,
        status: AssignmentStatus.PUBLISHED,
        fileUrl: metadata.fileUrl,
        fileName: metadata.fileName,
        mimeType: metadata.mimeType,
        totalMarks: totalMarks || null,
        dueAt: this.parseOptionalDate(dto.dueAt),
        closedAt: null,
        gradingEnabled: true,
        autoReleaseGrades: dto.autoReleaseGrades ?? true,
        gradingSetup: this.jsonValue(gradingSetup),
      } satisfies Prisma.ClassAssignmentUncheckedCreateInput;

      const existingAssignment = await tx.classAssignment.findFirst({
        where: { classId, worksheetDraftId: worksheet.id },
        orderBy: { createdAt: 'desc' },
      });
      const nextAssignment = existingAssignment
        ? await tx.classAssignment.update({
            where: { id: existingAssignment.id },
            data: {
              ...assignmentData,
              publishedAt: existingAssignment.publishedAt ?? publishedAt,
            },
          })
        : await tx.classAssignment.create({
            data: {
              ...assignmentData,
              publishedAt,
            },
          });

      if (students.length) {
        await tx.assignmentSubmission.createMany({
          data: students.map((student) => ({
            assignmentId: nextAssignment.id,
            studentId: student.studentId,
            status: AssignmentSubmissionStatus.NOT_STARTED,
            maxMarks: nextAssignment.totalMarks,
          })),
          skipDuplicates: true,
        });
      }

      await tx.worksheetDraft.update({
        where: { id: worksheet.id },
        data: { status: WorksheetDraftStatus.PUBLISHED, publishedAt },
      });

      const kbIds = worksheet.questions
        .map((question) => question.questionRef)
        .filter((id): id is string => Boolean(id));
      const existingUsage = kbIds.length
        ? await tx.worksheetQuestionUsage.findMany({
            where: { classId, questionId: { in: kbIds } },
            select: { questionId: true },
          })
        : [];
      const usageRows = newClassQuestionUsageRows({
        teacherId: userId,
        classId,
        questionIds: kbIds,
        alreadyUsed: existingUsage.map((row) => row.questionId),
      });
      if (usageRows.length) {
        await tx.worksheetQuestionUsage.createMany({ data: usageRows });
      }

      return nextAssignment;
    });

    // Describe figures then solve in the background so publish stays fast.
    // Describe runs first inside solveAssignmentQuestions.
    this.gradingQueue?.enqueueAssignmentSolve({ assignmentId: assignment.id });

    return assignment;
  }

  async createAssignmentFromWorksheet(userId: string, classId: string, worksheetId: string) {
    const prep = await this.getWorksheetPublishPrep(userId, classId, worksheetId);
    return this.publishWorksheetWithMarks(userId, classId, worksheetId, {
      marks: prep.questions.map((question) => ({
        worksheetQuestionId: question.id,
        maxMarks: question.marks ?? question.suggestedMarks,
      })),
      autoReleaseGrades: false,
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
        answerCopies: { select: this.answerCopySelect },
        questionGrades: { orderBy: { worksheetQuestion: { position: 'asc' } } },
      },
    });
  }

  async getAssignmentGradingHub(userId: string, classId: string, assignmentId: string) {
    const assignment = await this.getAccessibleAssignment(userId, classId, assignmentId);
    const submissions = await this.prisma.assignmentSubmission.findMany({
      where: { assignmentId },
      orderBy: [{ submittedAt: 'desc' }, { updatedAt: 'desc' }],
      include: {
        student: { select: { id: true, name: true, email: true } },
        answerCopies: { select: this.answerCopySelect },
        questionGrades: { orderBy: { worksheetQuestion: { position: 'asc' } } },
      },
    });

    return {
      assignment: {
        id: assignment.id,
        title: assignment.title,
        totalMarks: assignment.totalMarks,
        autoReleaseGrades: assignment.autoReleaseGrades,
        gradingEnabled: assignment.gradingEnabled,
      },
      submissions: submissions.map((submission) => {
        const summary = submission.gradingSummary as GradingSummary | null;
        const studentReport = submission.studentReport as StudentGradingReport | null;
        return {
          id: submission.id,
          student: submission.student,
          status: submission.status,
          gradingStatus: submission.gradingStatus,
          marksScored: submission.marksScored,
          maxMarks: submission.maxMarks,
          submittedAt: submission.submittedAt,
          gradedAt: submission.gradedAt,
          releasedToStudentAt: submission.releasedToStudentAt,
          needsReview: submission.questionGrades.some((grade) => grade.needsReview),
          gradingSummary: summary,
          briefReport: summary && 'verdict' in summary
            ? formatGradingSummaryBrief(summary as GradingSummary)
            : null,
          questionGrades: submission.questionGrades,
          answerCopies: submission.answerCopies,
          answerCopyCount: submission.answerCopies.length,
          hasFullReport: Boolean(studentReport || submission.questionGrades.length),
        };
      }),
    };
  }

  async releaseSubmissionGrades(
    userId: string,
    classId: string,
    assignmentId: string,
    submissionId: string,
  ) {
    await this.getAccessibleAssignment(userId, classId, assignmentId);
    const submission = await this.prisma.assignmentSubmission.findFirst({
      where: { id: submissionId, assignmentId },
    });
    if (!submission) throw new NotFoundException('Submission not found');
    if (submission.gradingStatus !== AssignmentGradingStatus.COMPLETED) {
      throw new BadRequestException('Submission grading is not complete');
    }

    const summary = submission.gradingSummary as GradingSummary | null;
    const nextSummary = summary ? { ...summary, reviewStatus: 'APPROVED' as const } : null;

    return this.prisma.assignmentSubmission.update({
      where: { id: submissionId },
      data: {
        status: AssignmentSubmissionStatus.GRADED,
        releasedToStudentAt: new Date(),
        reviewedById: userId,
        reviewedAt: new Date(),
        gradingSummary: nextSummary ? this.jsonValue(nextSummary) : undefined,
      },
    });
  }

  async releaseSubmissionGradesBulk(
    userId: string,
    classId: string,
    assignmentId: string,
    submissionIds: string[],
  ) {
    const results = [];
    for (const submissionId of submissionIds) {
      results.push(await this.releaseSubmissionGrades(userId, classId, assignmentId, submissionId));
    }
    return { released: results.length };
  }

  async getStudentGradingResult(
    userId: string,
    classId: string,
    assignmentId: string,
    style: 'en' | 'hinglish' = 'en',
  ) {
    const requester = await this.getRequester(userId);
    if (requester.role !== UserRole.STUDENT) throw new ForbiddenException('Student role required');
    await this.assertStudentInClass(classId, userId);

    const submission = await this.prisma.assignmentSubmission.findFirst({
      where: { assignmentId, studentId: userId },
      include: {
        assignment: { select: { classId: true, title: true, totalMarks: true } },
        questionGrades: {
          orderBy: { worksheetQuestion: { position: 'asc' } },
          select: {
            id: true,
            questionNumber: true,
            prompt: true,
            maxMarks: true,
            awardedMarks: true,
            extractedAnswer: true,
            studentWork: true,
            confidence: true,
            marking: true,
            worksheetQuestion: { select: { position: true, kind: true, metadata: true } },
          },
        },
      },
    });
    if (!submission || submission.assignment.classId !== classId) {
      throw new NotFoundException('Submission not found');
    }

    const hinglishAvailable = this.hinglishFeedback?.isAvailable() === true;

    if (submission.gradingStatus === AssignmentGradingStatus.FAILED) {
      const gradingError = sanitizeGradingErrorForStudent(
        extractGradingError(submission.gradingSummary),
      );
      return {
        assignmentTitle: submission.assignment.title,
        releasedAt: null,
        gradingStatus: submission.gradingStatus,
        gradingError,
        report: null,
        marksScored: submission.marksScored,
        maxMarks: submission.maxMarks ?? submission.assignment.totalMarks,
        teacherNote: submission.teacherNote,
        hinglishAvailable,
        feedbackStyle: 'en' as const,
      };
    }

    if (!submission.releasedToStudentAt) {
      return {
        assignmentTitle: submission.assignment.title,
        releasedAt: null,
        gradingStatus: submission.gradingStatus,
        report: null,
        marksScored: submission.marksScored,
        maxMarks: submission.maxMarks ?? submission.assignment.totalMarks,
        teacherNote: submission.teacherNote,
        hinglishAvailable,
        feedbackStyle: 'en' as const,
      };
    }

    const summary = submission.studentReport as StudentGradingReport | null;
    let report = buildRichStudentReportFromGrades(
      summary,
      submission.questionGrades.map((grade) => this.toStudentFacingGradeRow(grade)),
    );

    let feedbackStyle: 'en' | 'hinglish' = 'en';
    let feedbackStyleWarning: string | undefined;
    let feedbackStyleError: string | undefined;
    if (style === 'hinglish' && report && this.hinglishFeedback?.isAvailable()) {
      const applied = await this.hinglishFeedback.applyToReport({
        submissionId: submission.id,
        grades: submission.questionGrades.map((grade) => ({
          id: grade.id,
          questionNumber: grade.questionNumber,
          marking: grade.marking,
        })),
        report,
      });
      report = applied.report;
      feedbackStyle = applied.style;
      feedbackStyleWarning = applied.warning;
      feedbackStyleError = applied.error;
    }

    return {
      assignmentTitle: submission.assignment.title,
      releasedAt: submission.releasedToStudentAt,
      gradingStatus: submission.gradingStatus,
      report,
      marksScored: submission.marksScored,
      maxMarks: submission.maxMarks ?? submission.assignment.totalMarks,
      teacherNote: submission.teacherNote,
      hinglishAvailable,
      feedbackStyle,
      feedbackStyleWarning: feedbackStyleWarning ?? null,
      feedbackStyleError: feedbackStyleError ?? null,
    };
  }

  async getStudentLearningReflection(userId: string, classId: string, assignmentId: string) {
    const requester = await this.getRequester(userId);
    if (requester.role !== UserRole.STUDENT) throw new ForbiddenException('Student role required');
    await this.assertStudentInClass(classId, userId);

    const submission = await this.prisma.assignmentSubmission.findFirst({
      where: { assignmentId, studentId: userId },
      include: {
        assignment: {
          select: {
            classId: true,
            title: true,
            totalMarks: true,
            worksheetDraft: { select: { chapterLabel: true } },
          },
        },
      },
    });
    if (!submission || submission.assignment.classId !== classId) {
      throw new NotFoundException('Submission not found');
    }
    if (submission.gradingStatus !== AssignmentGradingStatus.COMPLETED) {
      throw new NotFoundException('Learning reflection is available after grading completes');
    }
    if (!submission.releasedToStudentAt) {
      throw new NotFoundException('Learning reflection is available after your teacher releases results');
    }

    const classRoom = await this.prisma.teacherClass.findUnique({
      where: { id: classId },
      select: { currentTopic: true },
    });

    const gradingSummary = submission.gradingSummary as GradingSummary | null;
    const studentReport = submission.studentReport as StudentGradingReport | null;
    const scoreEarned = submission.marksScored ?? gradingSummary?.scoreEarned ?? 0;
    const scorePossible = submission.maxMarks
      ?? submission.assignment.totalMarks
      ?? gradingSummary?.scorePossible
      ?? 0;

    const topic = resolveTopic({
      chapterLabel: submission.assignment.worksheetDraft?.chapterLabel,
      currentTopic: classRoom?.currentTopic,
      assignmentTitle: submission.assignment.title,
    });

    const currentChapterLabel = submission.assignment.worksheetDraft?.chapterLabel ?? null;

    const priorSubmissions = await this.prisma.assignmentSubmission.findMany({
      where: {
        studentId: userId,
        gradingStatus: AssignmentGradingStatus.COMPLETED,
        assignment: { classId },
        assignmentId: { not: assignmentId },
      },
      orderBy: [{ gradedAt: 'desc' }, { submittedAt: 'desc' }],
      include: {
        assignment: {
          select: {
            title: true,
            worksheetDraft: { select: { chapterLabel: true } },
          },
        },
      },
      take: 20,
    });

    let priorSnapshot: PriorSubmissionSnapshot | null = null;
    if (currentChapterLabel) {
      const topicMatch = priorSubmissions.find((row) =>
        topicsMatch(row.assignment.worksheetDraft?.chapterLabel, currentChapterLabel),
      );
      if (topicMatch) {
        priorSnapshot = {
          marksScored: topicMatch.marksScored,
          maxMarks: topicMatch.maxMarks,
          assignmentTitle: topicMatch.assignment.title,
        };
      }
    }
    if (!priorSnapshot && priorSubmissions.length > 0) {
      const fallback = priorSubmissions[0];
      priorSnapshot = {
        marksScored: fallback.marksScored,
        maxMarks: fallback.maxMarks,
        assignmentTitle: fallback.assignment.title,
      };
    }

    const studentStrengthFallback = studentReport?.items
      ?.flatMap((item) => item.strengths ?? [])
      .find((value) => value && value.length > 12)
      ?? null;

    return buildLearningReflection({
      assignmentTitle: submission.assignment.title,
      topic,
      scoreEarned,
      scorePossible,
      gradingSummary,
      studentStrengthFallback,
      priorSubmission: priorSnapshot,
      releasedToStudentAt: submission.releasedToStudentAt,
    });
  }

  async getTeacherSubmissionGradingResult(
    userId: string,
    classId: string,
    assignmentId: string,
    submissionId: string,
  ) {
    await this.getAccessibleAssignment(userId, classId, assignmentId);

    const submission = await this.prisma.assignmentSubmission.findFirst({
      where: { id: submissionId, assignmentId },
      include: {
        student: { select: { id: true, name: true, email: true } },
        assignment: { select: { classId: true, title: true, totalMarks: true, autoReleaseGrades: true } },
        answerCopies: { select: this.answerCopySelect },
        questionGrades: {
          orderBy: { worksheetQuestion: { position: 'asc' } },
          select: {
            questionNumber: true,
            prompt: true,
            maxMarks: true,
            awardedMarks: true,
            extractedAnswer: true,
            studentWork: true,
            confidence: true,
            marking: true,
            worksheetQuestion: { select: { position: true, kind: true, metadata: true } },
          },
        },
      },
    });
    if (!submission || submission.assignment.classId !== classId) {
      throw new NotFoundException('Submission not found');
    }

    const summary = submission.gradingSummary as GradingSummary | null;
    const studentSummary = submission.studentReport as StudentGradingReport | null;
    const report = buildRichStudentReportFromGrades(
      studentSummary,
      submission.questionGrades.map((grade) => this.toStudentFacingGradeRow(grade)),
    );

    return {
      assignmentTitle: submission.assignment.title,
      student: submission.student,
      gradingStatus: submission.gradingStatus,
      releasedToStudentAt: submission.releasedToStudentAt,
      gradedAt: submission.gradedAt,
      submittedAt: submission.submittedAt,
      marksScored: submission.marksScored,
      maxMarks: submission.maxMarks ?? submission.assignment.totalMarks,
      teacherNote: submission.teacherNote,
      autoReleaseGrades: submission.assignment.autoReleaseGrades,
      gradingSummary: summary,
      briefReport: summary && 'verdict' in summary
        ? formatGradingSummaryBrief(summary as GradingSummary)
        : null,
      gradingError: summary && typeof summary === 'object' && 'gradingError' in summary
        ? String((summary as { gradingError?: string }).gradingError ?? '')
        : null,
      report,
      answerCopies: submission.answerCopies,
    };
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
        reviewedById: userId,
        reviewedAt: new Date(),
        status: AssignmentSubmissionStatus.GRADED,
        gradedAt: new Date(),
        releasedToStudentAt: new Date(),
      },
    });
  }

  async listLessonPlans(userId: string, classId: string) {
    await this.getAccessibleClass(userId, classId);
    return this.prisma.lessonPlanDraft.findMany({
      where: { classId },
      orderBy: { updatedAt: 'desc' },
      include: {
        blocks: { orderBy: { position: 'asc' } },
      },
    });
  }

  async createLessonPlan(userId: string, classId: string, dto: CreateLessonPlanDto) {
    const classRoom = await this.getAccessibleClass(userId, classId);
    return this.prisma.lessonPlanDraft.create({
      data: {
        tenantId: classRoom.tenantId,
        classId,
        teacherId: userId,
        title: dto.title,
        topic: dto.topic,
        gradeLevel: dto.gradeLevel ?? classRoom.gradeLevel,
        durationMin: dto.durationMin ?? 45,
        status: dto.status ?? LessonPlanStatus.DRAFT,
        teachingGoal: dto.teachingGoal,
        homeworkNote: dto.homeworkNote,
        metadata: this.jsonValue(dto.metadata),
        blocks: dto.blocks?.length
          ? {
              create: this.normalizeLessonPlanBlocks(dto.blocks),
            }
          : undefined,
      },
      include: {
        blocks: { orderBy: { position: 'asc' } },
      },
    });
  }

  async updateLessonPlan(userId: string, classId: string, lessonPlanId: string, dto: UpdateLessonPlanDto) {
    await this.getAccessibleLessonPlan(userId, classId, lessonPlanId);
    return this.prisma.$transaction(async (tx) => {
      if (dto.blocks) {
        await tx.lessonPlanBlock.deleteMany({ where: { lessonPlanDraftId: lessonPlanId } });
      }
      return tx.lessonPlanDraft.update({
        where: { id: lessonPlanId },
        data: {
          title: dto.title,
          topic: dto.topic,
          gradeLevel: dto.gradeLevel === undefined ? undefined : dto.gradeLevel,
          durationMin: dto.durationMin,
          status: dto.status,
          teachingGoal: dto.teachingGoal === undefined ? undefined : dto.teachingGoal,
          homeworkNote: dto.homeworkNote === undefined ? undefined : dto.homeworkNote,
          metadata: this.jsonValue(dto.metadata),
          blocks: dto.blocks?.length
            ? {
                create: this.normalizeLessonPlanBlocks(dto.blocks),
              }
            : undefined,
        },
        include: {
          blocks: { orderBy: { position: 'asc' } },
        },
      });
    });
  }

  async generateLessonPlan(userId: string, classId: string, dto: GenerateLessonPlanDto) {
    const classRoom = await this.getAccessibleClass(userId, classId);
    const generated = await this.generateLessonPlanDraft(classRoom, userId, dto);
    return this.prisma.lessonPlanDraft.create({
      data: {
        tenantId: classRoom.tenantId,
        classId,
        teacherId: userId,
        title: generated.title,
        topic: generated.topic,
        gradeLevel: generated.gradeLevel,
        durationMin: generated.durationMin,
        status: LessonPlanStatus.READY,
        teachingGoal: generated.teachingGoal,
        homeworkNote: generated.homeworkNote,
        metadata: this.jsonValue(generated.metadata),
        blocks: generated.blocks.length ? { create: generated.blocks } : undefined,
      },
      include: {
        blocks: { orderBy: { position: 'asc' } },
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
          answerCopies: { select: this.answerCopySelect },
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
      assignments: submissions.map((submission) => {
        const gradingSummary = submission.gradingSummary as GradingSummary | null;
        return {
          submissionId: submission.id,
          assignmentId: submission.assignment.id,
          title: submission.assignment.title,
          dueAt: submission.assignment.dueAt,
          status: submission.status,
          gradingStatus: submission.gradingStatus,
          submittedAt: submission.submittedAt,
          gradedAt: submission.gradedAt,
          releasedToStudentAt: submission.releasedToStudentAt,
          marksScored: submission.marksScored,
          maxMarks: submission.maxMarks,
          gradingSummary: gradingSummary && 'verdict' in gradingSummary ? gradingSummary : null,
          hasFullReport: Boolean(submission.studentReport || submission.marksScored != null),
          answerCopies: submission.answerCopies.map((copy) => ({
            id: copy.id,
            kind: copy.kind,
            fileUrl: this.toPublicFileUrl(copy.fileUrl),
            fileName: copy.fileName,
            mimeType: copy.mimeType,
            sizeBytes: null,
          })),
        };
      }),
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
      currentChapter: classRoom.currentChapter,
      currentTopic: classRoom.currentTopic,
      syllabusProgress: classRoom.syllabusProgress,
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

  async listStudentClasses(userId: string) {
    const requester = await this.getRequester(userId);
    if (requester.role !== UserRole.STUDENT) throw new ForbiddenException('Student role required');

    const enrollments = await this.prisma.classEnrollment.findMany({
      where: { studentId: userId, status: ClassEnrollmentStatus.ACTIVE },
      orderBy: { joinedAt: 'desc' },
      include: {
        classRoom: {
          include: {
            teacher: { select: { id: true, name: true } },
            _count: { select: { announcements: true } },
            assignments: {
              where: { status: { in: [AssignmentStatus.PUBLISHED, AssignmentStatus.CLOSED] } },
              select: {
                id: true,
                submissions: {
                  where: { studentId: userId },
                  select: { status: true },
                },
              },
            },
          },
        },
      },
    });

    return enrollments.map(({ classRoom }) => ({
      id: classRoom.id,
      name: classRoom.name,
      subject: classRoom.subject,
      gradeLevel: classRoom.gradeLevel,
      section: classRoom.section,
      currentChapter: classRoom.currentChapter,
      currentTopic: classRoom.currentTopic,
      syllabusProgress: classRoom.syllabusProgress,
      teacher: classRoom.teacher,
      announcementCount: classRoom._count.announcements,
      assignmentCount: classRoom.assignments.length,
      pendingAssignmentCount: classRoom.assignments.filter((assignment) => {
        const status = assignment.submissions[0]?.status;
        return status !== AssignmentSubmissionStatus.SUBMITTED && status !== AssignmentSubmissionStatus.GRADED && status !== AssignmentSubmissionStatus.RETURNED;
      }).length,
    }));
  }

  async getStudentClass(userId: string, classId: string) {
    const requester = await this.getRequester(userId);
    if (requester.role !== UserRole.STUDENT) throw new ForbiddenException('Student role required');
    await this.assertStudentInClass(classId, userId);

    const classRoom = await this.prisma.teacherClass.findUniqueOrThrow({
      where: { id: classId },
      include: {
        teacher: { select: { id: true, name: true } },
        announcements: {
          where: {
            OR: [
              { expiresAt: null },
              { expiresAt: { gt: new Date() } },
            ],
          },
          orderBy: [{ pinned: 'desc' }, { publishedAt: 'desc' }],
        },
        assignments: {
          where: { status: { in: [AssignmentStatus.PUBLISHED, AssignmentStatus.CLOSED] } },
          orderBy: [{ publishedAt: 'desc' }, { createdAt: 'desc' }],
          include: {
            worksheetDraft: {
              select: {
                metadata: true,
                chapterLabel: true,
                exerciseLabel: true,
                bookLabel: true,
                questions: {
                  orderBy: { position: 'asc' },
                  select: {
                    position: true,
                    kind: true,
                    prompt: true,
                    marks: true,
                    sourceLabel: true,
                    questionRef: true,
                    options: true,
                    metadata: true,
                  },
                },
              },
            },
            submissions: {
              where: { studentId: userId },
              include: { answerCopies: { select: this.answerCopySelect } },
            },
          },
        },
      },
    });

    return {
      classRoom: {
        id: classRoom.id,
        name: classRoom.name,
        subject: classRoom.subject,
        gradeLevel: classRoom.gradeLevel,
        section: classRoom.section,
        currentChapter: classRoom.currentChapter,
        currentTopic: classRoom.currentTopic,
        syllabusProgress: classRoom.syllabusProgress,
        teacher: classRoom.teacher,
      },
      announcements: classRoom.announcements,
      assignments: await Promise.all(classRoom.assignments.map(async (assignment) => {
        const submission = assignment.submissions[0] ?? null;
        const worksheetQuestions = assignment.worksheetDraft?.questions ?? [];
        const questions = worksheetQuestions.length
          ? await resolveStudentAssignmentQuestions(
              worksheetQuestions,
              assignment.worksheetDraft?.metadata,
              this.kbRepo.isEnabled()
                ? (questionId) => this.kbRepo.fetchQuestionOptionsById(questionId)
                : undefined,
            )
          : [];
        return {
          id: assignment.id,
          title: assignment.title,
          instructions: assignment.instructions,
          kind: assignment.kind,
          status: assignment.status,
          totalMarks: assignment.totalMarks,
          dueAt: assignment.dueAt,
          publishedAt: assignment.publishedAt,
          fileUrl: this.toPublicFileUrl(assignment.fileUrl),
          fileName: assignment.fileName,
          topic: assignment.worksheetDraft?.chapterLabel
            ?? assignment.worksheetDraft?.exerciseLabel
            ?? null,
          chapterLabel: assignment.worksheetDraft?.chapterLabel ?? null,
          exerciseLabel: assignment.worksheetDraft?.exerciseLabel ?? null,
          bookLabel: assignment.worksheetDraft?.bookLabel ?? null,
          questions,
          submission: submission ? this.formatStudentPortalSubmission(submission) : null,
        };
      })),
    };
  }

  async submitStudentAssignment(
    userId: string,
    classId: string,
    assignmentId: string,
    payload: {
      answerText?: string;
      files?: Express.Multer.File[];
      pageNumbers?: number[];
      mcqAnswers?: string;
    },
  ) {
    const requester = await this.getRequester(userId);
    if (requester.role !== UserRole.STUDENT) throw new ForbiddenException('Student role required');
    await this.assertStudentInClass(classId, userId);

    const assignment = await this.prisma.classAssignment.findFirst({
      where: { id: assignmentId, classId, status: { in: [AssignmentStatus.PUBLISHED, AssignmentStatus.CLOSED] } },
      select: {
        id: true,
        title: true,
        instructions: true,
        totalMarks: true,
        gradingEnabled: true,
        gradingSetup: true,
        classRoom: { select: { gradeLevel: true, subject: true } },
        worksheetDraft: {
          select: {
            title: true,
            questions: {
              orderBy: { position: 'asc' },
              select: {
                id: true,
                position: true,
                prompt: true,
                answer: true,
                marks: true,
                sourceLabel: true,
                kind: true,
                options: true,
                questionRef: true,
                metadata: true,
                solution: true,
              },
            },
          },
        },
      },
    });
    if (!assignment) throw new NotFoundException('Assignment not found');

    // Older published homework may have gradingEnabled without a gradingSetup.
    // Rebuild from the worksheet so submit can still queue AI grading.
    let gradingSetup = assignment.gradingSetup;
    if (assignment.gradingEnabled && !gradingSetup) {
      gradingSetup = await this.ensureAssignmentGradingSetup(assignment);
    }
    const canQueueGrading = !!(assignment.gradingEnabled && gradingSetup);
    const answerText = payload.answerText?.trim() ?? '';
    const files = payload.files ?? [];
    if (!files.length) throw new BadRequestException('Answer sheet upload is required');

    const structuredAnswers = buildHomeworkStructuredAnswers(
      payload.mcqAnswers,
      assignment.worksheetDraft?.questions ?? [],
    );
    const savedFiles: Array<{ file: Express.Multer.File; pageNumber: number; saved: { key: string; url: string; sizeBytes: number } }> = [];
    for (const [index, file] of files.entries()) {
      const extension = `.${(file.originalname.split('.').pop() ?? '').toLowerCase()}`;
      const isPdf =
        file.mimetype === 'application/pdf'
        || (!file.mimetype && extension === '.pdf')
        || extension === '.pdf';
      const isImage =
        /^image\/(png|jpe?g|webp|heic|heif)$/i.test(file.mimetype || '')
        || ['.png', '.jpg', '.jpeg', '.webp', '.heic', '.heif'].includes(extension);
      if (!isPdf && !isImage) throw new BadRequestException('Only PDF or image submissions are allowed');
      const safeName = file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_');
      const blobKey = `student-submissions/${classId}/${assignmentId}/${userId}/${Date.now()}-${index}-${safeName}`;
      if (!this.storage) {
        throw new ServiceUnavailableException('File storage is not configured');
      }
      const saved = await this.storage.save(file.buffer, blobKey, {
        contentType: file.mimetype
          || (isPdf ? 'application/pdf' : extension === '.png' ? 'image/png' : extension === '.webp' ? 'image/webp' : 'image/jpeg'),
      });
      savedFiles.push({
        file,
        pageNumber: payload.pageNumbers?.[index] ?? index + 1,
        saved,
      });
    }
    if (!savedFiles.length) {
      throw new BadRequestException('Answer sheet upload is required');
    }
    const saved = await this.prisma.$transaction(async (tx) => {
      const existing = await tx.assignmentSubmission.findUnique({
        where: { assignmentId_studentId: { assignmentId, studentId: userId } },
        select: {
          id: true,
          submittedAt: true,
          firstSubmittedAt: true,
          resubmitCount: true,
          status: true,
          reopenedAfterReturn: true,
        },
      });

      const now = new Date();
      const isResubmit = !!(existing?.submittedAt || existing?.firstSubmittedAt);
      const firstSubmittedAt = existing?.firstSubmittedAt ?? existing?.submittedAt ?? now;
      const resubmitCount = isResubmit ? (existing?.resubmitCount ?? 0) + 1 : 0;
      const reopenedAfterReturn =
        existing?.reopenedAfterReturn === true ||
        (isResubmit && existing?.status === AssignmentSubmissionStatus.RETURNED);

      const submission = await tx.assignmentSubmission.upsert({
        where: { assignmentId_studentId: { assignmentId, studentId: userId } },
        create: {
          assignmentId,
          studentId: userId,
          status: AssignmentSubmissionStatus.SUBMITTED,
          answerText: answerText || null,
          structuredAnswers: structuredAnswers
            ? (structuredAnswers as unknown as Prisma.InputJsonValue)
            : Prisma.JsonNull,
          maxMarks: assignment.totalMarks,
          submittedAt: now,
          firstSubmittedAt: now,
          resubmitCount: 0,
          reopenedAfterReturn: false,
          gradingStatus: canQueueGrading
            ? AssignmentGradingStatus.QUEUED
            : AssignmentGradingStatus.NOT_SUBMITTED,
        },
        update: {
          status: AssignmentSubmissionStatus.SUBMITTED,
          answerText: answerText || undefined,
          structuredAnswers: structuredAnswers
            ? (structuredAnswers as unknown as Prisma.InputJsonValue)
            : Prisma.JsonNull,
          maxMarks: assignment.totalMarks,
          submittedAt: now,
          firstSubmittedAt,
          resubmitCount,
          reopenedAfterReturn,
          gradedAt: null,
          marksScored: null,
          gradingSummary: Prisma.JsonNull,
          studentReport: Prisma.JsonNull,
          gradingArtifacts: Prisma.JsonNull,
          releasedToStudentAt: null,
          gradingStatus: canQueueGrading
            ? AssignmentGradingStatus.QUEUED
            : AssignmentGradingStatus.NOT_SUBMITTED,
        },
      });

      await tx.assignmentQuestionGrade.deleteMany({ where: { submissionId: submission.id } });
      await tx.studentAnswerCopy.deleteMany({ where: { submissionId: submission.id } });

      let answerCopyId: string | null = null;
      for (const entry of savedFiles) {
        const answerCopy = await tx.studentAnswerCopy.create({
          data: {
            submissionId: submission.id,
            uploadedById: userId,
            kind: entry.file.mimetype === 'application/pdf' ? AnswerCopyKind.PDF : AnswerCopyKind.IMAGE,
            blobKey: entry.saved.key,
            fileUrl: entry.saved.url,
            fileName: entry.file.originalname,
            sizeBytes: entry.saved.sizeBytes,
            mimeType: entry.file.mimetype,
            ocrText: null,
            textContent: answerText || null,
            metadata: this.jsonValue(
              wrapAnswerCopyMetadata({ uploadedFrom: 'student-classroom', pageNumber: entry.pageNumber }),
            ),
          },
          select: { id: true },
        });
        answerCopyId = answerCopy.id;
      }

      const row = await tx.assignmentSubmission.findUniqueOrThrow({
        where: { id: submission.id },
        include: {
          answerCopies: { select: this.answerCopySelect },
          student: { select: { id: true, name: true, email: true, gradeLevel: true } },
        },
      });
      return { row, answerCopyId };
    });

    const gradingWillRun =
      !!(this.gradingQueue && canQueueGrading && savedFiles.length);

    let wrongNoteResult = { savedWrongNote: false };
    if (gradingWillRun) {
      await this.learningCapture
        ?.captureStudentLearningEvent({
          userId,
          source: 'homework',
          eventType: 'homework.submitted',
          entityType: 'assignment_submission',
          entityId: saved.row.id,
          idempotencyKey: `homework-submitted:${saved.row.id}`,
          rawPayload: versionedPayload('learningEventPayload', {
            assignmentId,
            fileCount: savedFiles.length,
            hasAnswerText: !!answerText,
          }),
        })
        .catch((err) => {
          this.logger.warn(`homework.submitted capture skipped: ${(err as Error).message}`);
        });
    } else {
      wrongNoteResult = await this.processAssignmentWrongNotes({
        userId,
        assignment,
        file: savedFiles[0]?.file,
        answerText,
        answerCopyId: saved.answerCopyId,
      });
    }

    if (gradingWillRun) {
      this.gradingQueue.enqueueSubmissionGrading({
        submissionId: saved.row.id,
        assignmentId,
        studentId: userId,
      });
    }

    return {
      submission: this.formatStudentPortalSubmission(saved.row),
      gradingQueued: gradingWillRun,
      savedWrongNote: wrongNoteResult.savedWrongNote,
      wrongNoteMessage: wrongNoteResult.savedWrongNote
        ? 'Wrong-note library updated from this submission.'
        : null,
    };
  }

  /**
   * Older homework may be gradingEnabled without gradingSetup (publish path changed).
   * Rebuild from worksheet questions and persist so student submits can be graded.
   */
  private async ensureAssignmentGradingSetup(assignment: {
    id: string;
    gradingSetup: Prisma.JsonValue | null;
    classRoom: { gradeLevel: GradeLevel | null; subject?: string | null };
    worksheetDraft: {
      questions: Array<{
        id: string;
        position: number;
        prompt: string;
        answer: string | null;
        marks: number | null;
        sourceLabel: string | null;
        kind: WorksheetQuestionKind;
        options: Prisma.JsonValue | null;
        questionRef: string | null;
        metadata: Prisma.JsonValue | null;
        solution: Prisma.JsonValue | null;
      }>;
    } | null;
  }): Promise<Prisma.JsonValue | null> {
    const questions = assignment.worksheetDraft?.questions ?? [];
    if (!questions.length) {
      this.logger.warn(
        `Cannot rebuild gradingSetup for assignment ${assignment.id}: worksheet has no questions`,
      );
      return null;
    }

    const marksByQuestionId = new Map(
      questions.map((question) => [question.id, question.marks ?? 1]),
    );
    const classLevel = this.gradeLevelToNumber(assignment.classRoom.gradeLevel) ?? null;
    const setup = buildGradingSetupFromWorksheetQuestions(
      questions as unknown as Parameters<typeof buildGradingSetupFromWorksheetQuestions>[0],
      marksByQuestionId,
      classLevel,
      correctorSubject(assignment.classRoom.subject),
    );
    if (!setup.questions.length) {
      this.logger.warn(`Rebuilt gradingSetup empty for assignment ${assignment.id}`);
      return null;
    }

    const stored = this.jsonValue(setup) as Prisma.InputJsonValue;
    await this.prisma.classAssignment.update({
      where: { id: assignment.id },
      data: { gradingSetup: stored },
    });
    this.logger.log(
      `Backfilled gradingSetup for assignment ${assignment.id} (${setup.questions.length} question(s))`,
    );
    return stored as Prisma.JsonValue;
  }
  private formatStudentPortalSubmission(submission: {
    id: string;
    status: AssignmentSubmissionStatus;
    gradingStatus: AssignmentGradingStatus;
    gradingProgress: Prisma.JsonValue;
    gradingSummary: Prisma.JsonValue;
    answerText: string | null;
    submittedAt: Date | null;
    marksScored: number | null;
    maxMarks: number | null;
    teacherNote: string | null;
    releasedToStudentAt: Date | null;
    answerCopies: Array<{
      id: string;
      kind: AnswerCopyKind;
      fileUrl: string | null;
      fileName: string | null;
      mimeType: string | null;
      ocrText: string | null;
      textContent: string | null;
    }>;
  }) {
    return {
      id: submission.id,
      status: submission.status,
      gradingStatus: submission.gradingStatus,
      gradingProgress: parseGradingProgress(submission.gradingProgress),
      gradingError: sanitizeGradingErrorForStudent(extractGradingError(submission.gradingSummary)),
      answerText: submission.answerText,
      submittedAt: submission.submittedAt,
      marksScored: submission.releasedToStudentAt ? submission.marksScored : null,
      maxMarks: submission.releasedToStudentAt ? submission.maxMarks : null,
      teacherNote: submission.releasedToStudentAt ? submission.teacherNote : null,
      releasedToStudentAt: submission.releasedToStudentAt,
      answerCopies: submission.answerCopies.map((copy) => ({
        id: copy.id,
        kind: copy.kind,
        fileUrl: this.toPublicFileUrl(copy.fileUrl),
        fileName: copy.fileName,
        mimeType: copy.mimeType,
        sizeBytes: null,
        ocrText: copy.ocrText,
        textContent: copy.textContent,
      })),
    };
  }

  private async processAssignmentWrongNotes({
    userId,
    assignment,
    file,
    answerText,
    answerCopyId,
  }: {
    userId: string;
    assignment: {
      title: string;
      instructions: string;
      classRoom: { gradeLevel: GradeLevel | null };
      worksheetDraft: {
        title: string;
        questions: Array<{ position: number; prompt: string; answer: string | null; marks: number | null; sourceLabel: string | null }>;
      } | null;
    };
    file?: Express.Multer.File;
    answerText: string;
    answerCopyId: string | null;
  }): Promise<{ savedWrongNote: boolean }> {
    if (!this.mathHelper) return { savedWrongNote: false };

    const question = this.buildWrongNoteQuestionContext(assignment);
    if (!question) return { savedWrongNote: false };

    try {
      const classLevel = this.gradeLevelToNumber(assignment.classRoom.gradeLevel);
      const result = file
        ? await this.mathHelper.ocrMarkWrongNote(userId, [file], {
            classLevel,
            question,
            studentAnswer: answerText || undefined,
          })
        : null;

      if (answerCopyId && result && 'ocr' in result) {
        const ocr = result.ocr ?? {};
        const ocrText = typeof ocr.text === 'string' ? ocr.text : null;
        if (ocrText) {
          await this.prisma.studentAnswerCopy.update({
            where: { id: answerCopyId },
            data: { ocrText },
          });
        }
      }

      if (!result) return { savedWrongNote: false };
      return { savedWrongNote: result.savedWrongNote === true };
    } catch (error) {
      this.logger.warn(`Could not process assignment wrong notes: ${(error as Error).message}`);
      return { savedWrongNote: false };
    }
  }

  private buildWrongNoteQuestionContext(assignment: {
    title: string;
    instructions: string;
    worksheetDraft: {
      title: string;
      questions: Array<{ position: number; prompt: string; answer: string | null; marks: number | null; sourceLabel: string | null }>;
    } | null;
  }) {
    const questions = assignment.worksheetDraft?.questions ?? [];
    if (questions.length) {
      return [
        `Worksheet: ${assignment.worksheetDraft?.title ?? assignment.title}`,
        ...questions.map((question) => [
          `Q${question.position}. ${question.prompt}`,
          question.answer ? `Expected answer: ${question.answer}` : null,
          question.marks != null ? `Marks: ${question.marks}` : null,
          question.sourceLabel ? `Source: ${question.sourceLabel}` : null,
        ].filter(Boolean).join('\n')),
      ].join('\n\n');
    }
    return [assignment.title, assignment.instructions].filter(Boolean).join('\n\n').trim();
  }

  private gradeLevelToNumber(gradeLevel: GradeLevel | null) {
    if (!gradeLevel) return undefined;
    const match = gradeLevel.match(/CLASS_(\d+)/);
    return match ? Number(match[1]) : undefined;
  }

  /**
   * Strip marker-only diagram captions from stored prompts and attach live
   * diagram image sources for the graded-report UI to render.
   */
  private toStudentFacingGradeRow(grade: {
    questionNumber: string;
    prompt: string;
    maxMarks: number;
    awardedMarks: number | null;
    extractedAnswer: string | null;
    studentWork: string | null;
    confidence: number | null;
    marking: unknown;
    worksheetQuestion?: {
      position: number | null;
      kind?: string | null;
      metadata?: unknown;
    } | null;
  }) {
    const meta =
      grade.worksheetQuestion?.metadata &&
      typeof grade.worksheetQuestion.metadata === 'object' &&
      !Array.isArray(grade.worksheetQuestion.metadata)
        ? (grade.worksheetQuestion.metadata as Record<string, unknown>)
        : {};
    const caption = collectReadyDiagramCaption(meta);
    const diagramImageUrls = collectDiagramImageUrls(meta);
    const questionType = typeof meta.questionType === 'string' ? meta.questionType : null;
    return {
      questionNumber: grade.questionNumber,
      prompt: stripDiagramCaptionFromPrompt(grade.prompt, caption),
      maxMarks: grade.maxMarks,
      awardedMarks: grade.awardedMarks,
      extractedAnswer: grade.extractedAnswer,
      studentWork: grade.studentWork,
      confidence: grade.confidence,
      marking: grade.marking,
      position: grade.worksheetQuestion?.position ?? null,
      kind: grade.worksheetQuestion?.kind ?? null,
      questionType,
      ...(diagramImageUrls.length ? { diagramImageUrls } : {}),
    };
  }

  private async getAccessibleWorksheet(userId: string, classId: string, worksheetId: string) {
    await this.getAccessibleClass(userId, classId);
    const worksheet = await this.prisma.worksheetDraft.findFirst({
      where: { id: worksheetId, classId },
      include: {
        questions: { orderBy: { position: 'asc' } },
        publishedAssignments: {
          select: { id: true, title: true, status: true, dueAt: true, publishedAt: true },
          orderBy: { createdAt: 'desc' },
        },
      },
    });
    if (!worksheet) throw new NotFoundException('Worksheet not found');
    return worksheet;
  }

  private async getAccessibleLessonPlan(userId: string, classId: string, lessonPlanId: string) {
    await this.getAccessibleClass(userId, classId);
    const lessonPlan = await this.prisma.lessonPlanDraft.findFirst({
      where: { id: lessonPlanId, classId },
      include: {
        blocks: { orderBy: { position: 'asc' } },
      },
    });
    if (!lessonPlan) throw new NotFoundException('Lesson plan not found');
    return lessonPlan;
  }

  async getAccessibleClass(userId: string, classId: string) {
    const requester = await this.getRequester(userId);
    this.assertTeacherOrAdmin(requester);
    const classRoom = await this.prisma.teacherClass.findUnique({
      where: { id: classId },
    });
    if (!classRoom) throw new NotFoundException('Class not found');
    if (requester.role === UserRole.ADMIN) return classRoom;
    if (classRoom.teacherId !== userId) {
      throw new ForbiddenException('This class was assigned to another teacher');
    }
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

  private async refreshPublishedGradingSetups(
    userId: string,
    classId: string,
    worksheetId: string,
  ) {
    const classRoom = await this.getAccessibleClass(userId, classId);
    const worksheet = await this.prisma.worksheetDraft.findUnique({
      where: { id: worksheetId },
      include: {
        questions: { orderBy: { position: 'asc' } },
        publishedAssignments: { select: { id: true, gradingSetup: true } },
      },
    });
    if (!worksheet?.publishedAssignments.length) return;
    const classLevel = this.gradeLevelToNumber(classRoom.gradeLevel) ?? null;
    const marksByQuestionId = new Map(
      worksheet.questions.map((question) => [question.id, question.marks ?? 1]),
    );
    const gradingSetup = buildGradingSetupFromWorksheetQuestions(
      worksheet.questions,
      marksByQuestionId,
      classLevel,
      correctorSubject(classRoom.subject),
    );
    for (const assignment of worksheet.publishedAssignments) {
      if (!assignment.gradingSetup) continue;
      await this.prisma.classAssignment.update({
        where: { id: assignment.id },
        data: { gradingSetup: this.jsonValue(gradingSetup) },
      });
    }
  }

  private async syncWorksheetQuestions(
    tx: Prisma.TransactionClient,
    worksheetId: string,
    questions: WorksheetQuestionInputDto[],
  ) {
    const POSITION_OFFSET = 10_000;
    const normalized = this.normalizeWorksheetQuestions(questions);
    const existing = await tx.worksheetQuestion.findMany({
      where: { worksheetDraftId: worksheetId },
      select: { id: true, position: true },
    });
    const existingIds = new Set(existing.map((row) => row.id));
    const keepIds = new Set(
      normalized
        .map((question) => question.id)
        .filter((id): id is string => Boolean(id && existingIds.has(id))),
    );
    const removedIds = existing.map((row) => row.id).filter((id) => !keepIds.has(id));
    if (removedIds.length) {
      await tx.worksheetQuestion.deleteMany({ where: { id: { in: removedIds } } });
    }
    if (keepIds.size) {
      await tx.worksheetQuestion.updateMany({
        where: { worksheetDraftId: worksheetId, id: { in: [...keepIds] } },
        data: { position: { increment: POSITION_OFFSET } },
      });
    }
    for (const question of normalized) {
      const data = this.worksheetQuestionWriteData(question);
      if (question.id && keepIds.has(question.id)) {
        await tx.worksheetQuestion.update({
          where: { id: question.id },
          data,
        });
      } else {
        await tx.worksheetQuestion.create({
          data: {
            ...data,
            worksheetDraftId: worksheetId,
          },
        });
      }
    }
  }

  private worksheetQuestionWriteData(
    question: ReturnType<TeacherClassroomService['normalizeWorksheetQuestions']>[number],
  ) {
    const { id: _id, ...data } = question;
    return data;
  }

  private normalizeWorksheetQuestions(questions: WorksheetQuestionInputDto[]) {
    return [...questions]
      .sort((a, b) => a.position - b.position)
      .map((question, index) => {
        const meta = (question.metadata ?? {}) as Record<string, unknown>;
        const questionType = meta.questionType ? String(meta.questionType) : undefined;
        const normalized = normalizeQuestionOptionsForStorage(
          question.options,
          question.prompt.trim(),
          questionType,
          question.kind,
        );

        return {
          id: question.id,
          position: index,
          kind: question.kind ?? WorksheetQuestionKind.FREE_RESPONSE,
          questionRef: question.questionRef,
          prompt: this.pgText(normalized.prompt),
          answer: this.pgText(question.answer),
          marks: question.marks,
          options: this.jsonValue(normalized.options ?? question.options ?? undefined),
          solution: this.jsonValue(question.solution),
          sourceLabel: this.pgText(question.sourceLabel),
          metadata: this.jsonValue(question.metadata),
        };
      });
  }

  private normalizeLessonPlanBlocks(blocks: LessonPlanBlockInputDto[]) {
    return [...blocks]
      .sort((a, b) => a.position - b.position)
      .map((block, index) => ({
        position: index,
        kind: block.kind,
        title: block.title.trim(),
        body: block.body.trim(),
        durationMin: block.durationMin,
        metadata: this.jsonValue(block.metadata),
      }));
  }

  private async loadWorksheetHints(
    classRoom: { subject: string; gradeLevel: GradeLevel | null },
    dto: GenerateWorksheetDto,
  ) {
    const sourceKind = dto.sourceKind ?? WorksheetSourceKind.TEACHER_FREEFORM;
    if (sourceKind !== WorksheetSourceKind.NCERT && sourceKind !== WorksheetSourceKind.NCERT_EXEMPLAR) {
      return [];
    }
    return this.prisma.classKnowledgeItem.findMany({
      where: {
        scope: KnowledgeSourceScope.GLOBAL,
        subject: dto.subject ?? classRoom.subject,
        gradeLevel: dto.gradeLevel ?? classRoom.gradeLevel ?? undefined,
        kind: sourceKind === WorksheetSourceKind.NCERT ? KnowledgeSourceKind.NCERT : KnowledgeSourceKind.NCERT_EXEMPLAR,
        ...(dto.chapterLabel ? { chapter: { contains: dto.chapterLabel, mode: 'insensitive' } } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: 5,
      select: {
        id: true,
        title: true,
        chapter: true,
        topic: true,
        description: true,
      },
    });
  }

  private async generateWorksheetDraft(
    classRoom: { id: string; name: string; subject: string; gradeLevel: GradeLevel | null },
    userId: string,
    dto: GenerateWorksheetDto,
    hints: Array<{ id: string; title: string; chapter: string | null; topic: string | null; description: string | null }>,
  ) {
    const aiDraft = await this.generateWorksheetWithAi(classRoom, userId, dto, hints);
    if (aiDraft) return aiDraft;
    const title = dto.title ?? ([dto.bookLabel, dto.chapterLabel, dto.exerciseLabel].filter(Boolean).join(' - ') || `${classRoom.name} worksheet`);
    return {
      title,
      sourceKind: dto.sourceKind ?? WorksheetSourceKind.TEACHER_FREEFORM,
      subject: dto.subject ?? classRoom.subject,
      gradeLevel: dto.gradeLevel ?? classRoom.gradeLevel,
      bookLabel: dto.bookLabel,
      chapterLabel: dto.chapterLabel,
      exerciseLabel: dto.exerciseLabel,
      instructions:
        dto.instructions ??
        `Solve the worksheet carefully and show complete working for each question from ${dto.bookLabel ?? 'the selected source'}.`,
      metadata: {
        generatedWith: this.ai ? 'fallback-after-ai' : 'fallback',
        hintTitles: hints.map((hint) => hint.title),
      },
      questions: this.buildWorksheetQuestionsFallback(dto).map((question, index) => ({
        position: index,
        kind: question.kind,
        questionRef: question.questionRef,
        prompt: question.prompt,
        answer: question.answer,
        marks: question.marks,
        options: this.jsonValue(question.options),
        solution: this.jsonValue(question.solution),
        sourceLabel: question.sourceLabel,
        metadata: this.jsonValue(question.metadata),
      })),
    };
  }

  private async generateWorksheetWithAi(
    classRoom: { name: string; subject: string; gradeLevel: GradeLevel | null },
    userId: string,
    dto: GenerateWorksheetDto,
    hints: Array<{ id: string; title: string; chapter: string | null; topic: string | null; description: string | null }>,
  ) {
    if (!this.ai) return null;
    try {
      const response = await this.ai.generateText(
        {
          system:
            'You create structured worksheet drafts for Indian school teachers. Return only valid JSON with keys title, instructions, metadata, and questions. Each question must include position, kind, questionRef, prompt, answer, marks, sourceLabel, and metadata.',
          prompt: JSON.stringify({
            className: classRoom.name,
            subject: dto.subject ?? classRoom.subject,
            gradeLevel: dto.gradeLevel ?? classRoom.gradeLevel,
            title: dto.title,
            sourceKind: dto.sourceKind ?? WorksheetSourceKind.TEACHER_FREEFORM,
            bookLabel: dto.bookLabel,
            chapterLabel: dto.chapterLabel,
            exerciseLabel: dto.exerciseLabel,
            questionRefs: dto.questionRefs,
            pastedText: dto.pastedText,
            instructions: dto.instructions,
            hints,
          }),
          jsonObject: true,
          maxTokens: 1800,
        },
        { userId, allowStale: true },
      );
      const parsed = this.parseJsonObject(response.text);
      if (!parsed) return null;
      const questions = Array.isArray(parsed.questions) ? parsed.questions : [];
      return {
        title: this.stringOrFallback(parsed.title, dto.title ?? `${classRoom.name} worksheet`),
        sourceKind: this.parseWorksheetSourceKind(parsed.sourceKind) ?? dto.sourceKind ?? WorksheetSourceKind.TEACHER_FREEFORM,
        subject: dto.subject ?? classRoom.subject,
        gradeLevel: dto.gradeLevel ?? classRoom.gradeLevel,
        bookLabel: dto.bookLabel,
        chapterLabel: dto.chapterLabel,
        exerciseLabel: dto.exerciseLabel,
        instructions: this.stringOrFallback(parsed.instructions, dto.instructions ?? 'Complete each question and show your working.'),
        metadata: {
          generatedWith: 'ai',
          usage: {
            inputTokens: response.inputTokens,
            outputTokens: response.outputTokens,
            stale: response.stale ?? false,
          },
          ...(this.objectOrEmpty(parsed.metadata)),
        },
        questions: questions
          .map((question, index) => this.normalizeGeneratedWorksheetQuestion(question, index))
          .filter(
            (question): question is NonNullable<ReturnType<typeof this.normalizeGeneratedWorksheetQuestion>> =>
              Boolean(question),
          ),
      };
    } catch {
      return null;
    }
  }

  private buildWorksheetQuestionsFallback(dto: GenerateWorksheetDto) {
    const pastedBlocks = dto.pastedText ? this.extractQuestionBlocks(dto.pastedText) : [];
    if (pastedBlocks.length) {
      return pastedBlocks.map((prompt, index) => ({
        position: index,
        kind: prompt.length > 180 ? WorksheetQuestionKind.LONG_ANSWER : WorksheetQuestionKind.FREE_RESPONSE,
        questionRef: `${index + 1}`,
        prompt,
        answer: null,
        marks: 2,
        options: undefined,
        solution: undefined,
        sourceLabel: [dto.bookLabel, dto.chapterLabel, dto.exerciseLabel].filter(Boolean).join(' - ') || null,
        metadata: this.jsonValue({ generatedFrom: 'pastedText' }),
      }));
    }
    const refs = (dto.questionRefs ?? '')
      .split(/[\n,]+/)
      .map((value) => value.trim())
      .filter(Boolean);
    if (refs.length) {
      return refs.map((ref, index) => ({
        position: index,
        kind: WorksheetQuestionKind.FREE_RESPONSE,
        questionRef: ref,
        prompt: `Solve ${dto.bookLabel ?? 'the selected book'} ${dto.chapterLabel ? `${dto.chapterLabel} ` : ''}${dto.exerciseLabel ? `${dto.exerciseLabel} ` : ''}question ${ref}.`,
        answer: null,
        marks: 2,
        options: undefined,
        solution: undefined,
        sourceLabel: [dto.bookLabel, dto.chapterLabel, dto.exerciseLabel].filter(Boolean).join(' - ') || null,
        metadata: this.jsonValue({ generatedFrom: 'questionRefs' }),
      }));
    }
    return [
      {
        position: 0,
        kind: WorksheetQuestionKind.FREE_RESPONSE,
        questionRef: '1',
        prompt: dto.instructions || dto.pastedText || 'Add your worksheet questions here.',
        answer: null,
        marks: 2,
        options: undefined,
        solution: undefined,
        sourceLabel: [dto.bookLabel, dto.chapterLabel, dto.exerciseLabel].filter(Boolean).join(' - ') || null,
        metadata: this.jsonValue({ generatedFrom: 'blank-template' }),
      },
    ];
  }

  private async generateLessonPlanDraft(
    classRoom: { name: string; subject: string; gradeLevel: GradeLevel | null },
    userId: string,
    dto: GenerateLessonPlanDto,
  ) {
    const aiDraft = await this.generateLessonPlanWithAi(classRoom, userId, dto);
    if (aiDraft) return aiDraft;
    const durationMin = dto.durationMin ?? 45;
    return {
      title: dto.title ?? `${dto.topic} lesson plan`,
      topic: dto.topic,
      gradeLevel: dto.gradeLevel ?? classRoom.gradeLevel,
      durationMin,
      teachingGoal: dto.teachingGoal ?? `Build confidence and fluency in ${dto.topic}.`,
      homeworkNote: dto.homeworkNote ?? `Assign 2-3 follow-up questions on ${dto.topic}.`,
      metadata: {
        generatedWith: this.ai ? 'fallback-after-ai' : 'fallback',
      },
      blocks: this.buildLessonPlanBlocksFallback(dto.topic, durationMin, dto.teacherNotes),
    };
  }

  private async generateLessonPlanWithAi(
    classRoom: { name: string; subject: string; gradeLevel: GradeLevel | null },
    userId: string,
    dto: GenerateLessonPlanDto,
  ) {
    if (!this.ai) return null;
    try {
      const response = await this.ai.generateText(
        {
          system:
            'You create classroom-ready lesson plans for Indian school teachers. Return only valid JSON with keys title, topic, teachingGoal, homeworkNote, metadata, and blocks. Each block must include position, kind, title, body, durationMin, and metadata.',
          prompt: JSON.stringify({
            className: classRoom.name,
            subject: classRoom.subject,
            gradeLevel: dto.gradeLevel ?? classRoom.gradeLevel,
            title: dto.title,
            topic: dto.topic,
            durationMin: dto.durationMin ?? 45,
            teachingGoal: dto.teachingGoal,
            homeworkNote: dto.homeworkNote,
            teacherNotes: dto.teacherNotes,
          }),
          jsonObject: true,
          maxTokens: 2200,
        },
        { userId, allowStale: true },
      );
      const parsed = this.parseJsonObject(response.text);
      if (!parsed) return null;
      const blocks = Array.isArray(parsed.blocks) ? parsed.blocks : [];
      return {
        title: this.stringOrFallback(parsed.title, dto.title ?? `${dto.topic} lesson plan`),
        topic: this.stringOrFallback(parsed.topic, dto.topic),
        gradeLevel: dto.gradeLevel ?? classRoom.gradeLevel,
        durationMin: this.numberOrFallback(parsed.durationMin, dto.durationMin ?? 45),
        teachingGoal: this.stringOrFallback(parsed.teachingGoal, dto.teachingGoal ?? `Develop fluency in ${dto.topic}.`),
        homeworkNote: this.stringOrFallback(parsed.homeworkNote, dto.homeworkNote ?? `Review today's learning on ${dto.topic}.`),
        metadata: {
          generatedWith: 'ai',
          usage: {
            inputTokens: response.inputTokens,
            outputTokens: response.outputTokens,
            stale: response.stale ?? false,
          },
          ...(this.objectOrEmpty(parsed.metadata)),
        },
        blocks: blocks
          .map((block, index) => this.normalizeGeneratedLessonPlanBlock(block, index))
          .filter(
            (block): block is NonNullable<ReturnType<typeof this.normalizeGeneratedLessonPlanBlock>> =>
              Boolean(block),
          ),
      };
    } catch {
      return null;
    }
  }

  private buildLessonPlanBlocksFallback(topic: string, durationMin: number, teacherNotes?: string) {
    const segments = [
      { kind: LessonPlanBlockKind.OBJECTIVE, title: 'Learning objective', share: 0.1, body: `Explain what students should understand about ${topic} by the end of class.` },
      { kind: LessonPlanBlockKind.WARMUP, title: 'Warm-up', share: 0.15, body: `Use a quick recap or starter question that connects prior knowledge to ${topic}.` },
      { kind: LessonPlanBlockKind.EXPLAIN, title: 'Direct instruction', share: 0.25, body: `Introduce the main idea, worked examples, and key vocabulary for ${topic}.` },
      { kind: LessonPlanBlockKind.GUIDED_PRACTICE, title: 'Guided practice', share: 0.2, body: `Solve examples together and ask students to explain each step aloud.` },
      { kind: LessonPlanBlockKind.INDEPENDENT_PRACTICE, title: 'Independent practice', share: 0.2, body: `Give a short worksheet or notebook practice set focused on ${topic}.` },
      { kind: LessonPlanBlockKind.ASSESSMENT, title: 'Check for understanding', share: 0.05, body: 'Use one exit-ticket style question to confirm understanding.' },
      { kind: LessonPlanBlockKind.HOMEWORK, title: 'Homework', share: 0.05, body: `Assign targeted follow-up problems on ${topic}.` },
    ];
    return segments.map((segment, index) => ({
      position: index,
      kind: segment.kind,
      title: segment.title,
      body: index === 2 && teacherNotes ? `${segment.body}\n\nTeacher note: ${teacherNotes}` : segment.body,
      durationMin: Math.max(2, Math.round(durationMin * segment.share)),
      metadata: this.jsonValue({ generatedFrom: 'fallback' }),
    }));
  }

  private normalizeGeneratedWorksheetQuestion(question: unknown, index: number) {
    if (!question || typeof question !== 'object') return null;
    const row = question as Record<string, unknown>;
    const prompt = typeof row.prompt === 'string' ? row.prompt.trim() : '';
    if (!prompt) return null;
    return {
      position: index,
      kind: this.parseWorksheetQuestionKind(row.kind) ?? WorksheetQuestionKind.FREE_RESPONSE,
      questionRef: typeof row.questionRef === 'string' ? row.questionRef : `${index + 1}`,
      prompt,
      answer: typeof row.answer === 'string' ? row.answer : null,
      marks: typeof row.marks === 'number' ? row.marks : defaultMarksForQuestionKind(
        this.parseWorksheetQuestionKind(row.kind) ?? WorksheetQuestionKind.FREE_RESPONSE,
      ),
      options: this.objectOrUndefined(row.options),
      solution: this.objectOrUndefined(row.solution),
      sourceLabel: typeof row.sourceLabel === 'string' ? row.sourceLabel : null,
      metadata: this.objectOrUndefined(row.metadata),
    };
  }

  private normalizeGeneratedLessonPlanBlock(block: unknown, index: number) {
    if (!block || typeof block !== 'object') return null;
    const row = block as Record<string, unknown>;
    const body = typeof row.body === 'string' ? row.body.trim() : '';
    const title = typeof row.title === 'string' ? row.title.trim() : '';
    if (!body || !title) return null;
    return {
      position: index,
      kind: this.parseLessonPlanBlockKind(row.kind) ?? LessonPlanBlockKind.NOTE,
      title,
      body,
      durationMin: typeof row.durationMin === 'number' ? row.durationMin : null,
      metadata: this.objectOrUndefined(row.metadata),
    };
  }

  private parseJsonObject(text: string) {
    const trimmed = text.trim();
    try {
      return JSON.parse(trimmed) as Record<string, unknown>;
    } catch {
      const fenced = trimmed.match(/```json\s*([\s\S]+?)```/i)?.[1] ?? trimmed.match(/```\s*([\s\S]+?)```/i)?.[1];
      if (!fenced) return null;
      try {
        return JSON.parse(fenced) as Record<string, unknown>;
      } catch {
        return null;
      }
    }
  }

  private parseWorksheetSourceKind(value: unknown) {
    if (typeof value !== 'string') return null;
    return Object.values(WorksheetSourceKind).includes(value as WorksheetSourceKind) ? (value as WorksheetSourceKind) : null;
  }

  private parseWorksheetQuestionKind(value: unknown) {
    if (typeof value !== 'string') return null;
    return Object.values(WorksheetQuestionKind).includes(value as WorksheetQuestionKind)
      ? (value as WorksheetQuestionKind)
      : null;
  }

  private async resolveCustomSelectBrowseChapter(query: {
    classLevel?: string;
    subject?: string;
    canonicalChapterId?: string;
    documentId?: string;
    chapterNumber?: string;
  }): Promise<{ classLevel: string; subject: string; chapterSelections: KbChapterSelection[] }> {
    const classLevel = query.classLevel?.trim();
    const subject = query.subject?.trim();
    if (!classLevel || !subject) {
      throw new BadRequestException('classLevel and subject are required.');
    }
    const chapterNumber = query.chapterNumber != null && query.chapterNumber !== ''
      ? Number(query.chapterNumber)
      : undefined;
    const dto = {
      classLevel,
      subject,
      difficulty: 'medium' as const,
      sections: [{ id: 'a', label: 'A', questionType: 'mcq' as const, questionCount: 1, marksPerQuestion: 1 }],
      chapterSelections: query.canonicalChapterId?.trim()
        ? [{ canonicalChapterId: query.canonicalChapterId.trim(), chapterNumber }]
        : query.documentId?.trim() && Number.isFinite(chapterNumber)
          ? [{ documentId: query.documentId.trim(), chapterNumber: chapterNumber as number }]
          : [],
    };
    if (!dto.chapterSelections.length) {
      throw new BadRequestException('Select a chapter to browse questions.');
    }
    return {
      classLevel,
      subject,
      chapterSelections: await this.resolveQuickChapterSelections(dto),
    };
  }

  private async resolveOntologyChapterCode(query: {
    classLevel: string;
    subject: string;
    canonicalChapterId?: string;
    chapterNumber?: string;
  }): Promise<string | null> {
    const grade = parseCurriculumGrade(query.classLevel);
    const ontologySubject = parseOntologySubject(query.subject);
    const bookChapter = parseBookChapterNumber({
      chapterNumber: query.chapterNumber,
      canonicalChapterId: query.canonicalChapterId,
    });
    if (grade == null || ontologySubject == null || bookChapter == null) return null;

    if (ontologySubject === 'math') {
      const catalogCode = catalogMathChapterCode(grade, bookChapter);
      if (catalogCode) return catalogCode;
    }

    const chapters = await this.prisma.ontologyChapter.findMany({
      where: { grade, subject: ontologySubject, status: 'active' },
      select: { chapterCode: true },
    });
    return pickOntologyChapterCode(chapters, bookChapter);
  }

  private async ontologyConceptCodesForFilter(requested: string): Promise<Set<string>> {
    const code = requested.trim();
    if (!code) return new Set();
    const rows = await this.prisma.ontologyConcept.findMany({
      where: {
        status: 'active',
        OR: [{ conceptCode: code }, { conceptId: code }],
      },
      select: { conceptCode: true, conceptId: true, conceptName: true },
    });
    if (!rows.length) return new Set();
    return new Set(conceptCodesForSelection(code, ontologyConceptsToOptions(rows)));
  }

  private async resolveQuickChapterSelections(
    dto: QuickGenerateWorksheetDto,
  ): Promise<KbChapterSelection[]> {
    const rawSelections = dto.chapterSelections ?? [];
    const canonicalIds = rawSelections
      .map((selection) => selection.canonicalChapterId?.trim())
      .filter((value): value is string => Boolean(value));

    if (canonicalIds.length) {
      if (canonicalIds.length !== rawSelections.length) {
        throw new BadRequestException(
          'Each chapter selection must include canonicalChapterId when using NCERT chapter mapping.',
        );
      }
      const expanded = await this.kbQuickCanonical.expandCanonicalChapterSelections(canonicalIds);
      if (!expanded.length) {
        throw new BadRequestException('No question sources found for the selected NCERT chapters.');
      }
      return expanded;
    }

    if (rawSelections.length) {
      if (!rawSelections.every((selection) => selection.documentId?.trim() && selection.chapterNumber != null)) {
        throw new BadRequestException('Each chapter selection must include documentId and chapterNumber.');
      }
      return rawSelections.map((selection) => ({
        documentId: selection.documentId!.trim(),
        chapterNumber: selection.chapterNumber!,
      }));
    }

    if (!dto.documentId?.trim()) {
      throw new BadRequestException('documentId is required when chapter selections are omitted.');
    }
    return (dto.chapterNumbers ?? []).map((chapterNumber) => ({
      documentId: dto.documentId!.trim(),
      chapterNumber,
    }));
  }

  private quickCanonicalChapterNumbers(
    dto: QuickGenerateWorksheetDto,
    chapterSelections: KbChapterSelection[],
  ): number[] {
    const fromCanonical = (dto.chapterSelections ?? [])
      .map((selection) => selection.chapterNumber)
      .filter((value): value is number => typeof value === 'number');
    if (fromCanonical.length === (dto.chapterSelections?.length ?? 0) && fromCanonical.length > 0) {
      return fromCanonical;
    }
    return [...new Set(chapterSelections.map((selection) => selection.chapterNumber))].sort(
      (a, b) => a - b,
    );
  }

  private resolveWorksheetDisplayTitle(worksheet: {
    title: string;
    chapterLabel?: string | null;
    metadata?: unknown;
  }): string {
    const metadata = (worksheet.metadata ?? {}) as Record<string, unknown>;
    const selections = Array.isArray(metadata.chapterSelections)
      ? (metadata.chapterSelections as Array<{ title?: string; chapterNumber?: number }>)
      : [];
    if (selections.length) {
      return buildQuickWorksheetTitle(selections);
    }
    if (/quick worksheet$/i.test(worksheet.title) && worksheet.chapterLabel) {
      return worksheet.chapterLabel.replace(/^Ch\s+/i, 'Chapter ').replace(/,\s*/g, ' · ');
    }
    return worksheet.title;
  }

  private formatQuickChapterLabel(
    dto: QuickGenerateWorksheetDto,
    chapterSelections: KbChapterSelection[],
  ): string {
    const numbers = this.quickCanonicalChapterNumbers(dto, chapterSelections);
    return numbers.map((chapterNumber) => `Ch ${chapterNumber}`).join(', ');
  }

  private mapQuickQuestionKind(value: QuickSectionQuestionType): WorksheetQuestionKind {
    switch (value) {
      case 'mcq':
        return WorksheetQuestionKind.MCQ;
      case 'very_short':
      case 'short':
        return WorksheetQuestionKind.SHORT_ANSWER;
      case 'long':
        return WorksheetQuestionKind.LONG_ANSWER;
      default:
        return WorksheetQuestionKind.FREE_RESPONSE;
    }
  }

  private parseClassLevelToGradeLevel(classLevel: string): GradeLevel | null {
    const normalized = classLevel.trim().toUpperCase().replace(/^CLASS[_\s-]*/, '');
    const key = `CLASS_${normalized}` as GradeLevel;
    return Object.values(GradeLevel).includes(key) ? key : null;
  }

  private parseLessonPlanBlockKind(value: unknown) {
    if (typeof value !== 'string') return null;
    return Object.values(LessonPlanBlockKind).includes(value as LessonPlanBlockKind) ? (value as LessonPlanBlockKind) : null;
  }

  private extractQuestionBlocks(text: string) {
    const normalized = text.replace(/\r/g, '').trim();
    if (!normalized) return [];
    const parts = normalized
      .split(/\n\s*\n/)
      .map((part) => part.trim())
      .filter(Boolean);
    if (parts.length > 1) return parts;
    const numbered = normalized.split(/\n(?=\s*(?:\d+[\).]|Q\d+[:.)-]))/).map((part) => part.trim()).filter(Boolean);
    return numbered.length > 1 ? numbered : [normalized];
  }

  private buildAssignmentInstructionsFromWorksheet(
    worksheet: {
      instructions: string | null;
      questions: Array<{ position: number; prompt: string; marks: number | null }>;
    },
    note?: string | null,
  ) {
    const questionLines = worksheet.questions.map((question, index) => {
      const marks = question.marks ? ` (${question.marks} marks)` : '';
      return `${index + 1}. ${question.prompt}${marks}`;
    });
    const trimmedNote = typeof note === 'string' ? note.trim() : '';
    return [
      trimmedNote || null,
      worksheet.instructions ?? 'Complete the worksheet and submit your work.',
      ...questionLines,
    ].filter(Boolean).join('\n\n');
  }

  private toPublicFileUrl(fileUrl: string | null | undefined): string | null {
    if (!fileUrl) return null;
    return this.storage?.publicPath(fileUrl) ?? fileUrl;
  }

  private readUploadMetadata(metadata: unknown) {
    const upload =
      metadata && typeof metadata === 'object' && 'upload' in (metadata as Record<string, unknown>)
        ? (metadata as Record<string, unknown>).upload
        : null;
    const row = upload && typeof upload === 'object' ? (upload as Record<string, unknown>) : {};
    return {
      fileUrl: this.toPublicFileUrl(typeof row.fileUrl === 'string' ? row.fileUrl : null),
      fileName: typeof row.fileName === 'string' ? row.fileName : null,
      mimeType: typeof row.mimeType === 'string' ? row.mimeType : null,
    };
  }

  private objectOrEmpty(value: unknown) {
    return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
  }

  private objectOrUndefined(value: unknown) {
    return value && typeof value === 'object' && !Array.isArray(value) ? (value as Prisma.InputJsonValue) : undefined;
  }

  private jsonValue(value: unknown) {
    if (value === undefined) return undefined;
    return this.stripNullBytesForJson(value) as Prisma.InputJsonValue;
  }

  /** Postgres text columns reject \\u0000; OCR/LLM extract sometimes includes them. */
  private pgText<T extends string | null | undefined>(value: T): T {
    if (typeof value !== 'string') return value;
    return (value.includes('\u0000') ? value.replace(/\u0000/g, '') : value) as T;
  }

  /** Postgres text/json rejects \\u0000; SVG/OCR payloads sometimes include them. */
  private stripNullBytesForJson(value: unknown): unknown {
    if (typeof value === 'string') {
      return value.includes('\u0000') ? value.replace(/\u0000/g, '') : value;
    }
    if (Array.isArray(value)) {
      return value.map((item) => this.stripNullBytesForJson(item));
    }
    if (value && typeof value === 'object') {
      const out: Record<string, unknown> = {};
      for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
        out[key] = this.stripNullBytesForJson(nested);
      }
      return out;
    }
    return value;
  }

  private stringOrFallback(value: unknown, fallback: string) {
    return typeof value === 'string' && value.trim() ? value.trim() : fallback;
  }

  private numberOrFallback(value: unknown, fallback: number) {
    return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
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
    currentChapter?: string | null;
    currentTopic?: string | null;
    syllabusProgress?: number | null;
    joinCode?: string | null;
    joinCodeEnabled?: boolean;
    updatedAt: Date;
    _count: { enrollments: number; assignments: number };
    activeHomeworkCount?: number;
    pendingSubmissionsCount?: number;
    weakConceptCount?: number;
    veryWeakConceptCount?: number;
    announcementCount?: number;
  }) {
    return {
      id: classRoom.id,
      name: classRoom.name,
      subject: classRoom.subject,
      gradeLevel: classRoom.gradeLevel,
      section: classRoom.section,
      currentChapter: classRoom.currentChapter ?? null,
      currentTopic: classRoom.currentTopic ?? null,
      syllabusProgress: classRoom.syllabusProgress ?? null,
      studentCount: classRoom._count.enrollments,
      assignmentCount: classRoom._count.assignments,
      activeHomeworkCount: classRoom.activeHomeworkCount ?? 0,
      pendingSubmissionsCount: classRoom.pendingSubmissionsCount ?? 0,
      weakConceptCount: classRoom.weakConceptCount ?? 0,
      veryWeakConceptCount: classRoom.veryWeakConceptCount ?? 0,
      announcementCount: classRoom.announcementCount ?? 0,
      joinCode: classRoom.joinCode,
      joinCodeEnabled: classRoom.joinCodeEnabled,
      updatedAt: classRoom.updatedAt,
    };
  }
}
