import { BadRequestException, Body, Controller, Get, Param, Patch, Post, UploadedFiles, UseGuards, UseInterceptors } from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { AssessmentsService } from './assessments.service';
import { ChapterTestDto, WeeklyAssessmentDto } from '../math-helper/dto/assessment.dto';
import { SubmitAssessmentAnswerDto } from './dto/submit-assessment-answer.dto';
import { RecordLearningEventDto } from './dto/record-learning-event.dto';
import { RequestAssessmentHintDto } from './dto/request-assessment-hint.dto';
import { SubmitAssessmentSessionDto } from './dto/submit-assessment-session.dto';

const assessmentUploadInterceptor = FilesInterceptor('file', 10, {
  limits: { fileSize: 12 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ok = file.mimetype.startsWith('image/')
      || file.mimetype === 'application/pdf'
      || file.originalname.toLowerCase().endsWith('.pdf');
    cb(ok ? null : new BadRequestException('Only image/* or PDF files are supported'), ok);
  },
});

@UseGuards(JwtAuthGuard)
@Controller('assessments/sessions')
export class AssessmentsController {
  constructor(private readonly service: AssessmentsService) {}

  @Post('chapter-test')
  createChapterTest(@CurrentUser('id') userId: string, @Body() dto: ChapterTestDto) {
    return this.service.createChapterTest(userId, dto);
  }

  @Post('weekly')
  createWeeklyTest(@CurrentUser('id') userId: string, @Body() dto: WeeklyAssessmentDto) {
    return this.service.createWeeklyTest(userId, dto);
  }

  @Get(':id')
  getSession(@CurrentUser('id') userId: string, @Param('id') id: string) {
    return this.service.getSession(userId, id);
  }

  @Patch(':id/start')
  startSession(@CurrentUser('id') userId: string, @Param('id') id: string) {
    return this.service.startSession(userId, id);
  }

  @Post(':id/answer')
  submitAnswer(
    @CurrentUser('id') userId: string,
    @Param('id') id: string,
    @Body() dto: SubmitAssessmentAnswerDto,
  ) {
    return this.service.submitAnswer(userId, id, dto);
  }

  @Post(':id/answer-upload')
  @UseInterceptors(assessmentUploadInterceptor)
  submitAnswerUpload(
    @CurrentUser('id') userId: string,
    @Param('id') id: string,
    @UploadedFiles() files: Express.Multer.File[] | undefined,
    @Body('questionIndex') questionIndex: string,
    @Body('durationSec') durationSec?: string,
    @Body('studentWork') studentWork?: string,
    @Body('confidence') confidence?: string,
    @Body('markedForReview') markedForReview?: string,
    @Body('deviceType') deviceType?: string,
    @Body('timeOfDay') timeOfDay?: string,
    @Body('hintsUsed') hintsUsed?: string,
  ) {
    if (!files?.length) {
      throw new BadRequestException('file is required (multipart field "file")');
    }
    const parsedIndex = Number.parseInt(questionIndex, 10);
    if (!Number.isInteger(parsedIndex) || parsedIndex < 0) {
      throw new BadRequestException('questionIndex is required');
    }
    const dto: SubmitAssessmentAnswerDto = {
      questionIndex: parsedIndex,
      studentWork: studentWork?.trim() || undefined,
      durationSec: durationSec ? Number.parseInt(durationSec, 10) : undefined,
      confidence: confidence ? Number.parseInt(confidence, 10) : undefined,
      markedForReview: markedForReview === 'true',
      deviceType: deviceType || undefined,
      timeOfDay: timeOfDay ? Number.parseInt(timeOfDay, 10) : undefined,
      hintsUsed: hintsUsed ? Number.parseInt(hintsUsed, 10) : undefined,
    };
    return this.service.submitAnswerWithFiles(userId, id, files, dto);
  }

  @Post(':id/hint')
  requestHint(
    @CurrentUser('id') userId: string,
    @Param('id') id: string,
    @Body() dto: RequestAssessmentHintDto,
  ) {
    return this.service.requestHint(userId, id, dto.questionIndex);
  }

  @Post(':id/submit')
  submitSession(
    @CurrentUser('id') userId: string,
    @Param('id') id: string,
    @Body() body: SubmitAssessmentSessionDto,
  ) {
    return this.service.submitSession(userId, id, body);
  }

  @Get(':id/result')
  getResult(@CurrentUser('id') userId: string, @Param('id') id: string) {
    return this.service.getResult(userId, id);
  }

  @Post(':id/events')
  recordEvent(
    @CurrentUser('id') userId: string,
    @Param('id') id: string,
    @Body() dto: RecordLearningEventDto,
  ) {
    return this.service.recordEvent(userId, id, dto.eventType, dto.payload ?? {});
  }
}
