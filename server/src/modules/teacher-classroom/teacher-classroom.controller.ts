import {
  Body,
  Controller,
  Delete,
  Get,
  Logger,
  NotFoundException,
  Param,
  Patch,
  Post,
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { diskStorage, memoryStorage } from 'multer';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import type { Response } from 'express';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { TeacherClassroomService } from './teacher-classroom.service';
import { CreateClassDto } from './dto/create-class.dto';
import { CreateKnowledgeItemDto } from './dto/create-knowledge-item.dto';
import { CreateAssignmentDto } from './dto/create-assignment.dto';
import { GradeSubmissionDto } from './dto/grade-submission.dto';
import { AddStudentDto, UpdateJoinCodeDto } from './dto/manage-student.dto';
import { CreateAnnouncementDto } from './dto/create-announcement.dto';
import { CreateWorksheetDto, GenerateWorksheetDto, UpdateWorksheetDto } from './dto/create-worksheet.dto';
import { CreateLessonPlanDto, GenerateLessonPlanDto, UpdateLessonPlanDto } from './dto/create-lesson-plan.dto';
import { resolvePrimaryLocalStorageRoot } from '../../common/utils/local-storage-path.util';
import { StorageService } from '../../infrastructure/storage/storage.service';

const storage = diskStorage({
  destination: async (_req, _file, cb) => {
    const base = process.env.STORAGE_LOCAL_DIR ?? './uploads';
    const dir = path.resolve(resolvePrimaryLocalStorageRoot(base), 'teacher-classroom');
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

  constructor(private readonly service: TeacherClassroomService) {}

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

  @Get(':classId/students/:studentId/analytics')
  getStudentAnalytics(
    @CurrentUser('id') userId: string,
    @Param('classId') classId: string,
    @Param('studentId') studentId: string,
  ) {
    return this.service.getStudentAnalytics(userId, classId, studentId);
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

  @Patch(':classId/worksheets/:worksheetId')
  updateWorksheet(
    @CurrentUser('id') userId: string,
    @Param('classId') classId: string,
    @Param('worksheetId') worksheetId: string,
    @Body() dto: UpdateWorksheetDto,
  ) {
    return this.service.updateWorksheet(userId, classId, worksheetId, dto);
  }

  @Post(':classId/worksheets/generate')
  generateWorksheet(
    @CurrentUser('id') userId: string,
    @Param('classId') classId: string,
    @Body() dto: GenerateWorksheetDto,
  ) {
    return this.service.generateWorksheet(userId, classId, dto);
  }

  @Post(':classId/worksheets/upload')
  @UseInterceptors(FileInterceptor('file', { storage: memoryStorage(), limits: { fileSize: 24 * 1024 * 1024 } }))
  uploadWorksheet(
    @CurrentUser('id') userId: string,
    @Param('classId') classId: string,
    @Body() dto: GenerateWorksheetDto,
    @UploadedFile() file?: Express.Multer.File,
  ) {
    return this.service.uploadWorksheet(userId, classId, dto, file);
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
  @UseInterceptors(FileInterceptor('file', { storage: memoryStorage(), limits: { fileSize: 16 * 1024 * 1024 } }))
  submitAssignment(
    @CurrentUser('id') userId: string,
    @Param('classId') classId: string,
    @Param('assignmentId') assignmentId: string,
    @Body('answerText') answerText?: string,
    @UploadedFile() file?: Express.Multer.File,
  ) {
    return this.service.submitStudentAssignment(userId, classId, assignmentId, { answerText, file });
  }
}

@UseGuards(JwtAuthGuard)
@Controller('files')
export class ServeFileController {
  private readonly logger = new Logger(ServeFileController.name);

  constructor(private readonly storage: StorageService) {}

  @Get('*path')
  async serveFile(
    @Param('path') pathParam: string | string[],
    @Res() res: Response,
  ) {
    const filePath = Array.isArray(pathParam) ? pathParam.join('/') : pathParam;
    const safePath = filePath.replace(/\.\./g, '').replace(/^\/+/, '');
    try {
      const file = await this.storage.readUrl(`/uploads/${safePath}`);
      res.setHeader('Content-Type', file.mimeType);
      res.setHeader('Content-Length', file.sizeBytes.toString());
      res.setHeader('Content-Disposition', `inline; filename="${file.fileName.replace(/"/g, '')}"`);
      return res.send(file.buffer);
    } catch (error) {
      this.logger.warn(`Could not serve stored file ${safePath}: ${(error as Error).message}`);
      throw new NotFoundException('File not found');
    }
  }
}
