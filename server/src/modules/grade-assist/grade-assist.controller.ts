import {
  Controller,
  Get,
  Logger,
  Param,
  Post,
  Res,
  UploadedFile,
  UploadedFiles,
  UseGuards,
  UseInterceptors,
  Body,
} from '@nestjs/common';
import type { Response } from 'express';
import { FileInterceptor, AnyFilesInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { GradeAssistService } from './grade-assist.service';

const UPLOAD_LIMIT = 12 * 1024 * 1024;

@UseGuards(JwtAuthGuard)
@Controller('teacher/classes/:classId/grade-assist')
export class GradeAssistController {
  private readonly logger = new Logger(GradeAssistController.name);

  constructor(private readonly service: GradeAssistService) {}

  @Get('health')
  async health(@CurrentUser('id') userId: string, @Param('classId') classId: string) {
    await this.service.assertClassAccess(userId, classId);
    return this.service.health();
  }

  @Post('extract-stream')
  @UseInterceptors(
    FileInterceptor('file', { storage: memoryStorage(), limits: { fileSize: UPLOAD_LIMIT } }),
  )
  async extractStream(
    @CurrentUser('id') userId: string,
    @Param('classId') classId: string,
    @UploadedFile() file: Express.Multer.File,
    @Res() res: Response,
  ) {
    res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('Transfer-Encoding', 'chunked');

    try {
      for await (const line of this.service.streamExtractQuestions(userId, classId, file)) {
        res.write(line);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Question extraction failed';
      this.logger.warn(`Grade assist extract failed: ${message}`);
      res.write(`${JSON.stringify({ type: 'error', message })}\n`);
    } finally {
      res.end();
    }
  }

  @Post('mark-stream')
  @UseInterceptors(
    AnyFilesInterceptor({ storage: memoryStorage(), limits: { fileSize: UPLOAD_LIMIT } }),
  )
  async markStream(
    @CurrentUser('id') userId: string,
    @Param('classId') classId: string,
    @Body() body: Record<string, unknown>,
    @UploadedFiles() files: Express.Multer.File[],
    @Res() res: Response,
  ) {
    res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('Transfer-Encoding', 'chunked');

    try {
      for await (const line of this.service.streamMarkCandidates(userId, classId, body, files ?? [])) {
        res.write(line);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Marking failed';
      this.logger.warn(`Grade assist mark failed: ${message}`);
      res.write(`${JSON.stringify({ type: 'error', message })}\n`);
    } finally {
      res.end();
    }
  }
}
