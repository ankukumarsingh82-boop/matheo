import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Logger,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
  Res,
  UploadedFile,
  UploadedFiles,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import type { Response } from 'express';
import { FileInterceptor, FilesInterceptor, AnyFilesInterceptor } from '@nestjs/platform-express';
import { diskStorage, memoryStorage } from 'multer';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { StorageService } from '../../infrastructure/storage/storage.service';
import { TeacherAnalyticsService } from '../teacher-analytics/teacher-analytics.service';
import { TeacherClassroomService } from './teacher-classroom.service';
import { CreateClassDto } from './dto/create-class.dto';
import { CreateKnowledgeItemDto } from './dto/create-knowledge-item.dto';
import { CreateAssignmentDto } from './dto/create-assignment.dto';
import { GradeSubmissionDto } from './dto/grade-submission.dto';
import { PublishWorksheetDto, ReleaseGradingBulkDto } from './dto/publish-worksheet.dto';
import { AddStudentDto, UpdateJoinCodeDto } from './dto/manage-student.dto';
import { CreateAnnouncementDto } from './dto/create-announcement.dto';
import { CreateWorksheetDto, CustomSelectWorksheetDto, GenerateWorksheetDto, QuickGenerateWorksheetDto, UpdateWorksheetDto, UpdateWorksheetQuestionMarksDto } from './dto/create-worksheet.dto';
import { WorksheetAiEditDto } from './dto/worksheet-ai-edit.dto';
import { CreateLessonPlanDto, GenerateLessonPlanDto, UpdateLessonPlanDto } from './dto/create-lesson-plan.dto';

const storage = diskStorage({
  destination: async (_req, _file, cb) => {
    const base = process.env.STORAGE_LOCAL_DIR ?? './uploads';
    const dir = path.resolve(process.cwd(), base, 'teacher-classroom');
    await fs.mkdir(dir, { recursive: true });
    cb(null, dir);
  },
  filename: (_req, file, cb) => {
    const safe = file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_');
    cb(null, `${Date.now()}-${safe}`);
  },
});

@UseGuards(JwtAuthGuard)
@Controller('teacher/classes')
export class TeacherClassroomController {
  private readonly logger = new Logger(TeacherClassroomController.name);

  constructor(
    private readonly service: TeacherClassroomService,
    private readonly analytics: TeacherAnalyticsService,
  ) {}

  @Get()
  listClasses(@CurrentUser('id') userId: string) {
    return this.service.listClasses(userId);
  }

  @Post()
  async createClass(@CurrentUser('id') userId: string, @Body() dto: CreateClassDto) {
    try {
      return await this.service.createClass(userId, dto);
    } catch (error) {
      this.logger.error(
        `createClass failed for user=${userId} name=${dto.name?.slice(0, 80) ?? 'unknown'} grade=${dto.gradeLevel ?? 'none'}`,
      );
      throw error;
    }
  }

  @Get(':classId')
  getClass(@CurrentUser('id') userId: string, @Param('classId') classId: string) {
    return this.service.getClass(userId, classId);
  }

  @Get(':classId/analytics/overview')
  getAnalyticsOverview(@CurrentUser('id') userId: string, @Param('classId') classId: string) {
    return this.analytics.getOverview(userId, classId);
  }

  @Get(':classId/analytics/students')
  getAnalyticsStudentRoster(@CurrentUser('id') userId: string, @Param('classId') classId: string) {
    return this.analytics.getStudentRoster(userId, classId);
  }

  @Get(':classId/students/:studentId/analytics/timeline')
  getStudentAnalyticsTimeline(
    @CurrentUser('id') userId: string,
    @Param('classId') classId: string,
    @Param('studentId') studentId: string,
    @Query('weeks') weeks?: string,
  ) {
    const parsedWeeks = weeks ? Number.parseInt(weeks, 10) : 8;
    return this.analytics.getStudentTimeline(userId, classId, studentId, parsedWeeks);
  }

  @Get(':classId/students/:studentId/analytics')
  getStudentAnalyticsDetail(
    @CurrentUser('id') userId: string,
    @Param('classId') classId: string,
    @Param('studentId') studentId: string,
  ) {
    return this.analytics.getStudentDetail(userId, classId, studentId);
  }

  @Get(':classId/students')
  listStudents(@CurrentUser('id') userId: string, @Param('classId') classId: string) {
    return this.service.listStudents(userId, classId);
  }

  @Post(':classId/students')
  addStudent(@CurrentUser('id') userId: string, @Param('classId') classId: string, @Body() dto: AddStudentDto) {
    return this.service.addStudent(userId, classId, dto);
  }

  @Delete(':classId/students/:studentId')
  removeStudent(
    @CurrentUser('id') userId: string,
    @Param('classId') classId: string,
    @Param('studentId') studentId: string,
  ) {
    return this.service.removeStudent(userId, classId, studentId);
  }

  @Patch(':classId/students/:studentId/archive')
  archiveStudent(
    @CurrentUser('id') userId: string,
    @Param('classId') classId: string,
    @Param('studentId') studentId: string,
  ) {
    return this.service.archiveStudent(userId, classId, studentId);
  }

  @Get(':classId/knowledge')
  listKnowledge(@CurrentUser('id') userId: string, @Param('classId') classId: string) {
    return this.service.listKnowledge(userId, classId);
  }

  @Post(':classId/knowledge/text')
  createTextKnowledge(
    @CurrentUser('id') userId: string,
    @Param('classId') classId: string,
    @Body() dto: CreateKnowledgeItemDto,
  ) {
    return this.service.createTextKnowledge(userId, classId, dto);
  }

  @Post(':classId/knowledge/pdf')
  @UseInterceptors(FileInterceptor('file', { storage, limits: { fileSize: 24 * 1024 * 1024 } }))
  createPdfKnowledge(
    @CurrentUser('id') userId: string,
    @Param('classId') classId: string,
    @Body() dto: CreateKnowledgeItemDto,
    @UploadedFile() file?: Express.Multer.File,
  ) {
    const fileDto = file
      ? {
          ...dto,
          fileUrl: `/uploads/teacher-classroom/${file.filename}`,
          fileName: file.originalname,
          mimeType: file.mimetype,
        }
      : dto;
    return this.service.createPdfKnowledge(userId, classId, fileDto);
  }

  @Get(':classId/knowledge/global')
  listGlobalKnowledge(@CurrentUser('id') userId: string, @Param('classId') classId: string) {
    return this.service.listGlobalKnowledge(userId, classId);
  }

  @Get(':classId/assignments')
  listAssignments(@CurrentUser('id') userId: string, @Param('classId') classId: string) {
    return this.service.listAssignments(userId, classId);
  }

  @Get(':classId/worksheets')
  listWorksheets(@CurrentUser('id') userId: string, @Param('classId') classId: string) {
    return this.service.listWorksheets(userId, classId);
  }

  @Post(':classId/worksheets')
  createWorksheet(
    @CurrentUser('id') userId: string,
    @Param('classId') classId: string,
    @Body() dto: CreateWorksheetDto,
  ) {
    return this.service.createWorksheet(userId, classId, dto);
  }

  @Post(':classId/worksheets/upload/extract-stream')
  @UseInterceptors(AnyFilesInterceptor({ storage: memoryStorage(), limits: { fileSize: 24 * 1024 * 1024 } }))
  async uploadWorksheetExtractStream(
    @CurrentUser('id') userId: string,
    @Param('classId') classId: string,
    @Body() dto: GenerateWorksheetDto,
    @UploadedFiles() uploads: Express.Multer.File[],
    @Res() res: Response,
  ) {
    res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('Transfer-Encoding', 'chunked');

    const files = (uploads ?? []).filter(
      (file) => file.fieldname === 'files' || file.fieldname === 'file',
    );

    try {
      for await (const line of this.service.streamWorksheetUploadExtract(userId, classId, dto, files)) {
        res.write(line);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Upload extraction failed';
      res.write(`${JSON.stringify({ type: 'error', message })}\n`);
    } finally {
      res.end();
    }
  }

  @Post(':classId/worksheets/upload')
  @UseInterceptors(AnyFilesInterceptor({ storage: memoryStorage(), limits: { fileSize: 24 * 1024 * 1024 } }))
  uploadWorksheet(
    @CurrentUser('id') userId: string,
    @Param('classId') classId: string,
    @Body() dto: GenerateWorksheetDto,
    @UploadedFiles() uploads?: Express.Multer.File[],
  ) {
    const files = (uploads ?? []).filter(
      (file) => file.fieldname === 'files' || file.fieldname === 'file',
    );
    return this.service.uploadWorksheet(userId, classId, dto, files);
  }

  @Post(':classId/worksheets/generate')
  generateWorksheet(
    @CurrentUser('id') userId: string,
    @Param('classId') classId: string,
    @Body() dto: GenerateWorksheetDto,
  ) {
    return this.service.generateWorksheet(userId, classId, dto);
  }

  @Post(':classId/worksheets/quick-generate')
  quickGenerateWorksheet(
    @CurrentUser('id') userId: string,
    @Param('classId') classId: string,
    @Body() dto: QuickGenerateWorksheetDto,
  ) {
    return this.service.quickGenerateWorksheet(userId, classId, dto);
  }

  @Post(':classId/worksheets/custom-select')
  customSelectWorksheet(
    @CurrentUser('id') userId: string,
    @Param('classId') classId: string,
    @Body() dto: CustomSelectWorksheetDto,
  ) {
    return this.service.customSelectWorksheet(userId, classId, dto);
  }

  @Patch(':classId/worksheets/:worksheetId')
  updateWorksheet(
    @CurrentUser('id') userId: string,
    @Param('classId') classId: string,
    @Param('worksheetId') worksheetId: string,
    @Body() dto: UpdateWorksheetDto,
  ) {
    return this.service.updateWorksheet(userId, classId, worksheetId, dto);
  }

  @Patch(':classId/worksheets/:worksheetId/questions/:questionId')
  updateWorksheetQuestionMarks(
    @CurrentUser('id') userId: string,
    @Param('classId') classId: string,
    @Param('worksheetId') worksheetId: string,
    @Param('questionId') questionId: string,
    @Body() dto: UpdateWorksheetQuestionMarksDto,
  ) {
    return this.service.updateWorksheetQuestionMarks(userId, classId, worksheetId, questionId, dto.marks);
  }

  @Post(':classId/worksheets/:worksheetId/questions/:questionId/ai-edit')
  aiEditWorksheetQuestion(
    @CurrentUser('id') userId: string,
    @Param('classId') classId: string,
    @Param('worksheetId') worksheetId: string,
    @Param('questionId') questionId: string,
    @Body() dto: WorksheetAiEditDto,
  ) {
    return this.service.aiEditWorksheetQuestion(userId, classId, worksheetId, questionId, dto);
  }

  @Post(':classId/worksheets/:worksheetId/questions/:questionId/diagram')
  @UseInterceptors(FileInterceptor('file', { storage: memoryStorage(), limits: { fileSize: 12 * 1024 * 1024 } }))
  uploadQuestionDiagram(
    @CurrentUser('id') userId: string,
    @Param('classId') classId: string,
    @Param('worksheetId') worksheetId: string,
    @Param('questionId') questionId: string,
    @UploadedFile() file: Express.Multer.File | undefined,
    @Body() body: { partIndex?: string; label?: string },
  ) {
    const partIndex =
      body.partIndex !== undefined && body.partIndex !== ''
        ? Number(body.partIndex)
        : undefined;
    return this.service.uploadQuestionDiagram(userId, classId, worksheetId, questionId, file, {
      partIndex: Number.isFinite(partIndex) ? partIndex : undefined,
      label: body.label,
    });
  }

  @Post(':classId/worksheets/:worksheetId/questions/:questionId/diagram/attach-asset')
  attachQuestionDiagramFromAsset(
    @CurrentUser('id') userId: string,
    @Param('classId') classId: string,
    @Param('worksheetId') worksheetId: string,
    @Param('questionId') questionId: string,
    @Body() body: { assetId: string; partIndex?: number; label?: string },
  ) {
    if (!body?.assetId?.trim()) {
      throw new BadRequestException('assetId is required');
    }
    return this.service.attachQuestionDiagramFromAsset(userId, classId, worksheetId, questionId, {
      assetId: body.assetId.trim(),
      partIndex: Number.isFinite(body.partIndex) ? body.partIndex : undefined,
      label: body.label,
    });
  }

  @Delete(':classId/worksheets/:worksheetId/questions/:questionId/diagram')
  removeQuestionDiagram(
    @CurrentUser('id') userId: string,
    @Param('classId') classId: string,
    @Param('worksheetId') worksheetId: string,
    @Param('questionId') questionId: string,
    @Query('partIndex') partIndexRaw?: string,
  ) {
    const partIndex =
      partIndexRaw !== undefined && partIndexRaw !== '' ? Number(partIndexRaw) : undefined;
    return this.service.removeQuestionDiagram(userId, classId, worksheetId, questionId, {
      partIndex: Number.isFinite(partIndex) ? partIndex : undefined,
    });
  }

  @Get(':classId/worksheets/:worksheetId/pdf')
  async downloadWorksheetPdf(
    @CurrentUser('id') userId: string,
    @Param('classId') classId: string,
    @Param('worksheetId') worksheetId: string,
    @Query('answerKey') answerKey: string | undefined,
    @Res() res: Response,
  ) {
    const pdf = await this.service.getWorksheetPdf(userId, classId, worksheetId, answerKey === '1' || answerKey === 'true');
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="worksheet-${worksheetId}.pdf"`);
    res.send(pdf);
  }

  @Get(':classId/kb/library')
  listKbLibrary(
    @CurrentUser('id') userId: string,
    @Param('classId') classId: string,
    @Query('classLevel') classLevel?: string,
    @Query('subject') subject?: string,
  ) {
    return this.service.listKbLibrary(userId, classId, classLevel, subject);
  }

  @Get(':classId/kb/chapters')
  listKbChapters(
    @CurrentUser('id') userId: string,
    @Param('classId') classId: string,
    @Query('documentId') documentId?: string,
    @Query('classLevel') classLevel?: string,
    @Query('subject') subject?: string,
  ) {
    return this.service.listKbChapters(userId, classId, { documentId, classLevel, subject });
  }

  @Get(':classId/kb/concepts')
  listKbConcepts(
    @CurrentUser('id') userId: string,
    @Param('classId') classId: string,
    @Query('classLevel') classLevel?: string,
    @Query('subject') subject?: string,
    @Query('canonicalChapterId') canonicalChapterId?: string,
    @Query('documentId') documentId?: string,
    @Query('chapterNumber') chapterNumber?: string,
  ) {
    return this.service.listKbConcepts(userId, classId, {
      classLevel,
      subject,
      canonicalChapterId,
      documentId,
      chapterNumber,
    });
  }

  @Get(':classId/kb/questions')
  listKbQuestions(
    @CurrentUser('id') userId: string,
    @Param('classId') classId: string,
    @Query('classLevel') classLevel?: string,
    @Query('subject') subject?: string,
    @Query('canonicalChapterId') canonicalChapterId?: string,
    @Query('documentId') documentId?: string,
    @Query('chapterNumber') chapterNumber?: string,
    @Query('questionType') questionType?: string,
    @Query('concept') concept?: string,
    @Query('offset') offset?: string,
    @Query('limit') limit?: string,
  ) {
    return this.service.listKbQuestions(userId, classId, {
      classLevel,
      subject,
      canonicalChapterId,
      documentId,
      chapterNumber,
      questionType,
      concept,
      offset,
      limit,
    });
  }

  @Get(':classId/kb/new-ingest-type-counts')
  listNewIngestTypeCounts(
    @CurrentUser('id') userId: string,
    @Param('classId') classId: string,
    @Query('classLevel') classLevel?: string,
    @Query('subject') subject?: string,
    @Query('canonicalChapterIds') canonicalChapterIds?: string,
    @Query('documentId') documentId?: string,
    @Query('chapterNumber') chapterNumber?: string,
  ) {
    return this.service.listNewIngestTypeCounts(userId, classId, {
      classLevel,
      subject,
      canonicalChapterIds,
      documentId,
      chapterNumber,
    });
  }

  @Post(':classId/assignments')
  createAssignment(
    @CurrentUser('id') userId: string,
    @Param('classId') classId: string,
    @Body() dto: CreateAssignmentDto,
  ) {
    return this.service.createAssignment(userId, classId, dto);
  }

  @Post(':classId/assignments/:assignmentId/publish')
  publishAssignment(
    @CurrentUser('id') userId: string,
    @Param('classId') classId: string,
    @Param('assignmentId') assignmentId: string,
  ) {
    return this.service.publishAssignment(userId, classId, assignmentId);
  }

  @Post(':classId/assignments/:assignmentId/close')
  closeAssignment(
    @CurrentUser('id') userId: string,
    @Param('classId') classId: string,
    @Param('assignmentId') assignmentId: string,
  ) {
    return this.service.closeAssignment(userId, classId, assignmentId);
  }

  @Get(':classId/assignments/:assignmentId/submissions')
  listSubmissions(
    @CurrentUser('id') userId: string,
    @Param('classId') classId: string,
    @Param('assignmentId') assignmentId: string,
  ) {
    return this.service.listSubmissions(userId, classId, assignmentId);
  }

  @Patch(':classId/assignments/:assignmentId/submissions/:submissionId/grade')
  gradeSubmission(
    @CurrentUser('id') userId: string,
    @Param('classId') classId: string,
    @Param('assignmentId') assignmentId: string,
    @Param('submissionId') submissionId: string,
    @Body() dto: GradeSubmissionDto,
  ) {
    return this.service.gradeSubmission(userId, classId, assignmentId, submissionId, dto);
  }

  @Post(':classId/assignments/from-worksheet/:worksheetId')
  createAssignmentFromWorksheet(
    @CurrentUser('id') userId: string,
    @Param('classId') classId: string,
    @Param('worksheetId') worksheetId: string,
  ) {
    return this.service.createAssignmentFromWorksheet(userId, classId, worksheetId);
  }

  @Get(':classId/worksheets/:worksheetId/publish-prep')
  getWorksheetPublishPrep(
    @CurrentUser('id') userId: string,
    @Param('classId') classId: string,
    @Param('worksheetId') worksheetId: string,
  ) {
    return this.service.getWorksheetPublishPrep(userId, classId, worksheetId);
  }

  @Post(':classId/worksheets/:worksheetId/publish')
  publishWorksheetWithMarks(
    @CurrentUser('id') userId: string,
    @Param('classId') classId: string,
    @Param('worksheetId') worksheetId: string,
    @Body() dto: PublishWorksheetDto,
  ) {
    return this.service.publishWorksheetWithMarks(userId, classId, worksheetId, dto);
  }

  @Get(':classId/assignments/:assignmentId/grading')
  getAssignmentGradingHub(
    @CurrentUser('id') userId: string,
    @Param('classId') classId: string,
    @Param('assignmentId') assignmentId: string,
  ) {
    return this.service.getAssignmentGradingHub(userId, classId, assignmentId);
  }

  @Post(':classId/assignments/:assignmentId/submissions/:submissionId/release')
  releaseSubmissionGrades(
    @CurrentUser('id') userId: string,
    @Param('classId') classId: string,
    @Param('assignmentId') assignmentId: string,
    @Param('submissionId') submissionId: string,
  ) {
    return this.service.releaseSubmissionGrades(userId, classId, assignmentId, submissionId);
  }

  @Post(':classId/assignments/:assignmentId/submissions/release-bulk')
  releaseSubmissionGradesBulk(
    @CurrentUser('id') userId: string,
    @Param('classId') classId: string,
    @Param('assignmentId') assignmentId: string,
    @Body() dto: ReleaseGradingBulkDto,
  ) {
    return this.service.releaseSubmissionGradesBulk(userId, classId, assignmentId, dto.submissionIds);
  }

  @Get(':classId/assignments/:assignmentId/submissions/:submissionId/grading-result')
  getTeacherSubmissionGradingResult(
    @CurrentUser('id') userId: string,
    @Param('classId') classId: string,
    @Param('assignmentId') assignmentId: string,
    @Param('submissionId') submissionId: string,
  ) {
    return this.service.getTeacherSubmissionGradingResult(userId, classId, assignmentId, submissionId);
  }

  @Get(':classId/lesson-plans')
  listLessonPlans(@CurrentUser('id') userId: string, @Param('classId') classId: string) {
    return this.service.listLessonPlans(userId, classId);
  }

  @Post(':classId/lesson-plans')
  createLessonPlan(
    @CurrentUser('id') userId: string,
    @Param('classId') classId: string,
    @Body() dto: CreateLessonPlanDto,
  ) {
    return this.service.createLessonPlan(userId, classId, dto);
  }

  @Patch(':classId/lesson-plans/:lessonPlanId')
  updateLessonPlan(
    @CurrentUser('id') userId: string,
    @Param('classId') classId: string,
    @Param('lessonPlanId') lessonPlanId: string,
    @Body() dto: UpdateLessonPlanDto,
  ) {
    return this.service.updateLessonPlan(userId, classId, lessonPlanId, dto);
  }

  @Post(':classId/lesson-plans/generate')
  generateLessonPlan(
    @CurrentUser('id') userId: string,
    @Param('classId') classId: string,
    @Body() dto: GenerateLessonPlanDto,
  ) {
    return this.service.generateLessonPlan(userId, classId, dto);
  }

  @Get(':classId/announcements')
  listAnnouncements(@CurrentUser('id') userId: string, @Param('classId') classId: string) {
    return this.service.listAnnouncements(userId, classId);
  }

  @Post(':classId/announcements')
  createAnnouncement(
    @CurrentUser('id') userId: string,
    @Param('classId') classId: string,
    @Body() dto: CreateAnnouncementDto,
  ) {
    return this.service.createAnnouncement(userId, classId, dto);
  }

  @Patch(':classId/announcements/:announcementId')
  updateAnnouncement(
    @CurrentUser('id') userId: string,
    @Param('classId') classId: string,
    @Param('announcementId') announcementId: string,
    @Body() dto: Partial<CreateAnnouncementDto>,
  ) {
    return this.service.updateAnnouncement(userId, classId, announcementId, dto);
  }

  @Delete(':classId/announcements/:announcementId')
  deleteAnnouncement(
    @CurrentUser('id') userId: string,
    @Param('classId') classId: string,
    @Param('announcementId') announcementId: string,
  ) {
    return this.service.deleteAnnouncement(userId, classId, announcementId);
  }

  @Post(':classId/join-code/regenerate')
  regenerateJoinCode(@CurrentUser('id') userId: string, @Param('classId') classId: string) {
    return this.service.regenerateJoinCode(userId, classId);
  }

  @Patch(':classId/join-code')
  updateJoinCode(
    @CurrentUser('id') userId: string,
    @Param('classId') classId: string,
    @Body() dto: UpdateJoinCodeDto,
  ) {
    return this.service.updateJoinCode(userId, classId, dto);
  }
}

@Controller('classes/join-code')
export class ClassJoinCodeController {
  constructor(private readonly service: TeacherClassroomService) {}

  @Get(':joinCode')
  preview(@Param('joinCode') joinCode: string) {
    return this.service.previewJoinCode(joinCode);
  }

  @UseGuards(JwtAuthGuard)
  @Post(':joinCode/join')
  join(@CurrentUser('id') userId: string, @Param('joinCode') joinCode: string) {
    return this.service.joinByCode(userId, joinCode);
  }
}

@UseGuards(JwtAuthGuard)
@Controller('student/classes')
export class StudentClassroomController {
  constructor(private readonly service: TeacherClassroomService) {}

  @Get()
  listClasses(@CurrentUser('id') userId: string) {
    return this.service.listStudentClasses(userId);
  }

  @Get(':classId')
  getClass(@CurrentUser('id') userId: string, @Param('classId') classId: string) {
    return this.service.getStudentClass(userId, classId);
  }

  @Post(':classId/assignments/:assignmentId/submit')
  @UseInterceptors(FilesInterceptor('files', 20, { storage: memoryStorage(), limits: { fileSize: 16 * 1024 * 1024 } }))
  submitAssignment(
    @CurrentUser('id') userId: string,
    @Param('classId') classId: string,
    @Param('assignmentId') assignmentId: string,
    @Body('answerText') answerText?: string,
    @Body('pageNumbers') pageNumbersRaw?: string,
    @UploadedFiles() files?: Express.Multer.File[],
  ) {
    const pageNumbers = parsePageNumbers(pageNumbersRaw);
    return this.service.submitStudentAssignment(userId, classId, assignmentId, { answerText, files: files ?? [], pageNumbers });
  }

  @Get(':classId/assignments/:assignmentId/my-grading-result')
  getMyGradingResult(
    @CurrentUser('id') userId: string,
    @Param('classId') classId: string,
    @Param('assignmentId') assignmentId: string,
    @Query('style') style?: string,
  ) {
    const feedbackStyle = style === 'hinglish' ? 'hinglish' : 'en';
    return this.service.getStudentGradingResult(userId, classId, assignmentId, feedbackStyle);
  }

  @Get(':classId/assignments/:assignmentId/my-learning-reflection')
  getMyLearningReflection(
    @CurrentUser('id') userId: string,
    @Param('classId') classId: string,
    @Param('assignmentId') assignmentId: string,
  ) {
    return this.service.getStudentLearningReflection(userId, classId, assignmentId);
  }
}

function parsePageNumbers(raw?: string): number[] | undefined {
  if (!raw?.trim()) return undefined;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return undefined;
    return parsed.map((value) => Number(value)).filter((value) => Number.isFinite(value) && value > 0);
  } catch {
    return undefined;
  }
}

@UseGuards(JwtAuthGuard)
@Controller('files')
export class ServeFileController {
  constructor(private readonly storage: StorageService) {}

  @Get('*path')
  async serveFile(
    @Param('path') filePath: string | string[],
    @Res() res: Response,
  ) {
    const rawPath = Array.isArray(filePath) ? filePath.join('/') : String(filePath ?? '');
    const safePath = rawPath.replace(/\.\./g, '').replace(/^\/+/, '');
    const stored = await this.storage.read(safePath);
    const contentType = stored.contentType ?? contentTypeFromPath(safePath);
    if (contentType) {
      res.setHeader('Content-Type', contentType);
    }
    res.setHeader('Content-Length', stored.buffer.byteLength);
    return res.send(stored.buffer);
  }
}

function contentTypeFromPath(filePath: string): string | undefined {
  switch (path.extname(filePath).toLowerCase()) {
    case '.pdf':
      return 'application/pdf';
    case '.png':
      return 'image/png';
    case '.jpg':
    case '.jpeg':
      return 'image/jpeg';
    case '.gif':
      return 'image/gif';
    case '.webp':
      return 'image/webp';
    case '.heic':
      return 'image/heic';
    default:
      return undefined;
  }
}
