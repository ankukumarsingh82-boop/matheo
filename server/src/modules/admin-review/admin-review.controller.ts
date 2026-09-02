import {
  Controller,
  Get,
  Param,
  Post,
  Res,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import type { Response } from 'express';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { AdminGuard } from '../../common/guards/admin.guard';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { AdminAuditInterceptor } from '../admin/admin-audit.interceptor';
import { AdminReviewService } from './admin-review.service';

@UseGuards(JwtAuthGuard, AdminGuard)
@UseInterceptors(AdminAuditInterceptor)
@Controller('admin/review')
export class AdminReviewController {
  constructor(private readonly service: AdminReviewService) {}

  @Get('teachers')
  listTeachers() {
    return this.service.listTeachers();
  }

  @Post('impersonate/:teacherId')
  impersonate(
    @CurrentUser('id') adminId: string,
    @Param('teacherId') teacherId: string,
  ) {
    return this.service.impersonate(adminId, teacherId);
  }

  @Get('teachers/:teacherId/classes')
  listTeacherClasses(@Param('teacherId') teacherId: string) {
    return this.service.listTeacherClasses(teacherId);
  }

  @Get('classes/:classId/worksheets')
  listClassWorksheets(@Param('classId') classId: string) {
    return this.service.listClassWorksheets(classId);
  }

  @Get('worksheets/:worksheetId')
  getWorksheet(@Param('worksheetId') worksheetId: string) {
    return this.service.getWorksheetDetail(worksheetId);
  }

  @Get('worksheets/:worksheetId/students')
  listWorksheetStudents(@Param('worksheetId') worksheetId: string) {
    return this.service.listWorksheetStudents(worksheetId);
  }

  @Get('worksheets/:worksheetId/pdf')
  async streamWorksheetPdf(
    @Param('worksheetId') worksheetId: string,
    @Res() res: Response,
  ) {
    const file = await this.service.getWorksheetPdfFile(worksheetId);
    this.sendFile(res, file);
  }

  @Get('worksheets/:worksheetId/file')
  async streamWorksheetFile(
    @Param('worksheetId') worksheetId: string,
    @Res() res: Response,
  ) {
    const file = await this.service.getWorksheetUploadFile(worksheetId);
    this.sendFile(res, file);
  }

  @Get('submissions/:submissionId')
  getSubmission(@Param('submissionId') submissionId: string) {
    return this.service.getSubmissionDetail(submissionId);
  }

  @Get('submissions/:submissionId/files/:copyId')
  async streamSubmissionFile(
    @Param('submissionId') submissionId: string,
    @Param('copyId') copyId: string,
    @Res() res: Response,
  ) {
    const file = await this.service.getSubmissionCopyFile(submissionId, copyId);
    this.sendFile(res, file);
  }

  private sendFile(
    res: Response,
    file: { buffer: Buffer; contentType: string; fileName: string },
  ) {
    res.setHeader('Content-Type', file.contentType);
    res.setHeader('Content-Disposition', `inline; filename="${file.fileName.replace(/"/g, '')}"`);
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(file.buffer);
  }
}
