import { Controller, Get, Post, Patch, Body, Query, Param, Res, UploadedFiles, UseInterceptors, UseGuards } from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { WrongNotesService } from './wrong-notes.service';
import { CreateManualWrongNoteDto, CreateWrongNoteDto } from './dto/create-wrong-note.dto';
import { QueryWrongNotesDto } from './dto/query-wrong-notes.dto';
import { ReviewWrongNoteDto } from './dto/review-wrong-note.dto';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { CurrentLang, Lang } from '../../common/i18n/current-lang.decorator';

/**
 * 오답노트 라우트.
 * UI ↔ 라우트:
 *  - 오답노트 페이지 헤더 4 stat        → GET /stats
 *  - 그리드 + 필터/정렬                 → GET /
 *  - 사진 등록                          → POST /upload-photo
 *  - 직접 입력                          → POST /
 *  - PDF 업로드                         → POST /upload-pdf
 *  - 단건 + 유사문제                    → GET /:id
 *  - 상태 변경 (analyzing → mastered)   → PATCH /:id/status
 *  - 대시보드 최근 오답 카드 3개        → GET /recent
 */
@UseGuards(JwtAuthGuard)
@Controller('wrong-notes')
export class WrongNotesController {
  constructor(private readonly service: WrongNotesService) {}

  @Get('stats')
  getStats(@CurrentUser('id') userId: string, @Query('classId') classId?: string) {
    return this.service.getStats(userId, classId?.trim() || undefined);
  }

  @Get('recent')
  getRecent(@CurrentUser('id') userId: string, @CurrentLang() lang: Lang, @Query('limit') limit = 3) {
    return this.service.getRecent(userId, +limit, lang);
  }

  @Get('due')
  getDue(@CurrentUser('id') userId: string, @CurrentLang() lang: Lang, @Query('limit') limit?: string) {
    return this.service.getDue(userId, limit ? +limit : undefined, lang);
  }

  @Get()
  list(@CurrentUser('id') userId: string, @CurrentLang() lang: Lang, @Query() query: QueryWrongNotesDto) {
    return this.service.list(userId, query, lang);
  }

  @Get(':id')
  getOne(@CurrentUser('id') userId: string, @CurrentLang() lang: Lang, @Param('id') id: string) {
    return this.service.getOne(userId, id, lang);
  }

  @Post()
  create(@CurrentUser('id') userId: string, @Body() dto: CreateWrongNoteDto) {
    return this.service.create(userId, dto);
  }

  @Post('stream')
  async createStream(
    @CurrentUser('id') userId: string,
    @Body() dto: CreateWrongNoteDto,
    @Res() res: Response,
  ) {
    await writeNdjson(res, this.service.createStream(userId, dto));
  }

  @Post('manual')
  @UseInterceptors(FilesInterceptor('image', 1, { limits: { fileSize: 12 * 1024 * 1024 } }))
  createManual(
    @CurrentUser('id') userId: string,
    @Body() dto: CreateManualWrongNoteDto,
    @UploadedFiles() files?: Express.Multer.File[],
  ) {
    return this.service.createManual(userId, dto, files ?? []);
  }

  @Post('upload-photo')
  @UseInterceptors(FilesInterceptor('image', 10))
  uploadPhoto(
    @CurrentUser('id') userId: string,
    @CurrentLang() lang: Lang,
    @UploadedFiles() files: Express.Multer.File[],
    @Body('classLevel') classLevel?: string,
    @Body('question') question?: string,
    @Body('studentAnswer') studentAnswer?: string,
  ) {
    const parsedClassLevel = classLevel ? Number(classLevel) : undefined;
    return this.service.uploadPhoto(userId, files, lang, { classLevel: parsedClassLevel, question, studentAnswer });
  }

  @Post('upload-photo-stream')
  @UseInterceptors(FilesInterceptor('image', 10))
  async uploadPhotoStream(
    @CurrentUser('id') userId: string,
    @CurrentLang() lang: Lang,
    @UploadedFiles() files: Express.Multer.File[],
    @Res() res: Response,
    @Body('classLevel') classLevel?: string,
    @Body('question') question?: string,
    @Body('studentAnswer') studentAnswer?: string,
  ) {
    const parsedClassLevel = classLevel ? Number(classLevel) : undefined;
    await writeNdjson(res, this.service.uploadPhotoStream(userId, files, lang, { classLevel: parsedClassLevel, question, studentAnswer }));
  }

  @Post('upload-pdf')
  @UseInterceptors(FilesInterceptor('pdf', 10))
  uploadPdf(
    @CurrentUser('id') userId: string,
    @CurrentLang() lang: Lang,
    @UploadedFiles() files: Express.Multer.File[],
    @Body('classLevel') classLevel?: string,
    @Body('question') question?: string,
    @Body('studentAnswer') studentAnswer?: string,
  ) {
    const parsedClassLevel = classLevel ? Number(classLevel) : undefined;
    return this.service.uploadPdf(userId, files, lang, { classLevel: parsedClassLevel, question, studentAnswer });
  }

  @Post('upload-pdf-stream')
  @UseInterceptors(FilesInterceptor('pdf', 10))
  async uploadPdfStream(
    @CurrentUser('id') userId: string,
    @CurrentLang() lang: Lang,
    @UploadedFiles() files: Express.Multer.File[],
    @Res() res: Response,
    @Body('classLevel') classLevel?: string,
    @Body('question') question?: string,
    @Body('studentAnswer') studentAnswer?: string,
  ) {
    const parsedClassLevel = classLevel ? Number(classLevel) : undefined;
    await writeNdjson(res, this.service.uploadPdfStream(userId, files, lang, { classLevel: parsedClassLevel, question, studentAnswer }));
  }

  @Patch(':id/status')
  updateStatus(
    @CurrentUser('id') userId: string,
    @Param('id') id: string,
    @Body('status') status: string,
  ) {
    return this.service.updateStatus(userId, id, status);
  }

  @Post(':id/review')
  review(
    @CurrentUser('id') userId: string,
    @Param('id') id: string,
    @Body() dto: ReviewWrongNoteDto,
  ) {
    return this.service.review(userId, id, dto);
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
