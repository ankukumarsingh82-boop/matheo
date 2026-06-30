import { BadRequestException, Body, Controller, Delete, Get, Param, Patch, Post, Res, UploadedFiles, UseGuards, UseInterceptors } from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { AddCustomQuestionDto, ChapterTestDto, EditAssessmentQuestionDto, WeeklyAssessmentDto } from './dto/assessment.dto';
import { SolveMathHelperDto } from './dto/solve-math-helper.dto';
import { TutorChatDto } from './dto/tutor-chat.dto';
import { MathHelperService } from './math-helper.service';

@UseGuards(JwtAuthGuard)
@Controller('math-helper')
export class MathHelperController {
  constructor(private readonly service: MathHelperService) {}

  @Get('health')
  health() {
    return this.service.health();
  }

  @Get('curriculum/chapters')
  chapters() {
    return this.service.chapters();
  }

  @Post('solve')
  solve(@CurrentUser('id') userId: string, @Body() dto: SolveMathHelperDto) {
    return this.service.solve(userId, dto);
  }

  @Post('offline/solve')
  queueOfflineSolve(@CurrentUser('id') userId: string, @Body() dto: SolveMathHelperDto) {
    return this.service.enqueueOfflineSolve(userId, dto);
  }

  @Get('offline-requests')
  listOfflineRequests(@CurrentUser('id') userId: string) {
    return this.service.listOfflineRequests(userId);
  }

  @Patch('offline-requests/:id/viewed')
  markOfflineRequestViewed(@CurrentUser('id') userId: string, @Param('id') requestId: string) {
    return this.service.markOfflineRequestViewed(userId, requestId);
  }

  @Delete('offline-requests/:id')
  removeOfflineRequest(@CurrentUser('id') userId: string, @Param('id') requestId: string) {
    return this.service.removeOfflineRequest(userId, requestId);
  }

  @Post('tutor-chat')
  tutorChat(@CurrentUser('id') userId: string, @Body() dto: TutorChatDto) {
    return this.service.tutorChat(userId, dto);
  }

  @Post('solve-stream')
  async solveStream(
    @CurrentUser('id') userId: string,
    @Body() dto: SolveMathHelperDto,
    @Res() res: Response,
  ) {
    await writeNdjson(res, this.service.solveStream(userId, dto));
  }

  @Post('ocr-solve')
  @UseInterceptors(FilesInterceptor('file', 10, {
    limits: { fileSize: 12 * 1024 * 1024 },
    fileFilter: (_req, file, cb) => {
      const ok = file.mimetype.startsWith('image/') || file.mimetype === 'application/pdf' || file.originalname.toLowerCase().endsWith('.pdf');
      cb(ok ? null : new BadRequestException('Only image/* or PDF files are supported'), ok);
    },
  }))
  ocrSolve(
    @CurrentUser('id') userId: string,
    @UploadedFiles() files: Express.Multer.File[] | undefined,
    @Body('classLevel') classLevel?: string,
    @Body('studentAnswer') studentAnswer?: string,
  ) {
    if (!files?.length) throw new BadRequestException('file is required (multipart field "file")');
    const parsedClassLevel = classLevel ? Number(classLevel) : undefined;
    if (parsedClassLevel !== undefined && (!Number.isInteger(parsedClassLevel) || parsedClassLevel < 7 || parsedClassLevel > 12)) {
      throw new BadRequestException('classLevel must be an integer between 7 and 12');
    }
    return this.service.ocrSolve(userId, files, { classLevel: parsedClassLevel, studentAnswer });
  }

  @Post('offline/ocr-solve')
  @UseInterceptors(FilesInterceptor('file', 10, {
    limits: { fileSize: 12 * 1024 * 1024 },
    fileFilter: (_req, file, cb) => {
      const ok = file.mimetype.startsWith('image/') || file.mimetype === 'application/pdf' || file.originalname.toLowerCase().endsWith('.pdf');
      cb(ok ? null : new BadRequestException('Only image/* or PDF files are supported'), ok);
    },
  }))
  queueOfflineOcrSolve(
    @CurrentUser('id') userId: string,
    @UploadedFiles() files: Express.Multer.File[] | undefined,
    @Body('classLevel') classLevel?: string,
    @Body('studentAnswer') studentAnswer?: string,
  ) {
    if (!files?.length) throw new BadRequestException('file is required (multipart field "file")');
    const parsedClassLevel = classLevel ? Number(classLevel) : undefined;
    if (parsedClassLevel !== undefined && (!Number.isInteger(parsedClassLevel) || parsedClassLevel < 7 || parsedClassLevel > 12)) {
      throw new BadRequestException('classLevel must be an integer between 7 and 12');
    }
    return this.service.enqueueOfflineOcrSolve(userId, files, { classLevel: parsedClassLevel, studentAnswer });
  }

  @Post('ocr-solve-stream')
  @UseInterceptors(FilesInterceptor('file', 10, {
    limits: { fileSize: 12 * 1024 * 1024 },
    fileFilter: (_req, file, cb) => {
      const ok = file.mimetype.startsWith('image/') || file.mimetype === 'application/pdf' || file.originalname.toLowerCase().endsWith('.pdf');
      cb(ok ? null : new BadRequestException('Only image/* or PDF files are supported'), ok);
    },
  }))
  async ocrSolveStream(
    @CurrentUser('id') userId: string,
    @UploadedFiles() files: Express.Multer.File[] | undefined,
    @Res() res: Response,
    @Body('classLevel') classLevel?: string,
    @Body('studentAnswer') studentAnswer?: string,
  ) {
    if (!files?.length) throw new BadRequestException('file is required (multipart field "file")');
    const parsedClassLevel = classLevel ? Number(classLevel) : undefined;
    if (parsedClassLevel !== undefined && (!Number.isInteger(parsedClassLevel) || parsedClassLevel < 7 || parsedClassLevel > 12)) {
      throw new BadRequestException('classLevel must be an integer between 7 and 12');
    }
    await writeNdjson(res, this.service.ocrSolveStream(userId, files, { classLevel: parsedClassLevel, studentAnswer }));
  }

  @Post('assessments/chapter-test')
  chapterTest(@CurrentUser('id') userId: string, @Body() dto: ChapterTestDto) {
    return this.service.chapterTest(userId, dto);
  }

  @Post('assessments/weekly')
  weekly(@CurrentUser('id') userId: string, @Body() dto: WeeklyAssessmentDto) {
    return this.service.weekly(userId, dto);
  }

  @Post('assessments/question-edit')
  editAssessmentQuestion(@CurrentUser('id') userId: string, @Body() dto: EditAssessmentQuestionDto) {
    return this.service.editAssessmentQuestion(userId, dto);
  }

  @Get('custom-paper')
  customPaper(@CurrentUser('id') userId: string) {
    return this.service.customPaper(userId);
  }

  @Post('custom-paper/questions')
  addCustomQuestion(@CurrentUser('id') userId: string, @Body() dto: AddCustomQuestionDto) {
    return this.service.addCustomQuestion(userId, dto);
  }

  @Delete('custom-paper')
  clearCustomPaper(@CurrentUser('id') userId: string) {
    return this.service.clearCustomPaper(userId);
  }
}

async function writeNdjson(res: Response, events: AsyncIterable<Record<string, unknown>>) {
  res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('X-Accel-Buffering', 'no');
  try {
    for await (const event of events) {
      res.write(`${JSON.stringify(event)}\n`);
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Stream failed';
    res.write(`${JSON.stringify({ type: 'error', message })}\n`);
  } finally {
    res.end();
  }
}
