import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { correctorSubject } from '../../common/subject';
import { CorrectorService } from '../assignment-grading/corrector.service';
import {
  gradeLevelToClassNumber,
  type CorrectorGradingSetup,
} from '../assignment-grading/grading-setup.mapper';
import { TeacherClassroomService } from '../teacher-classroom/teacher-classroom.service';

const MAX_BYTES = 12 * 1024 * 1024;
const IMAGE_MIMES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);
const PDF_MIME = 'application/pdf';

export type GradeAssistCandidateInput = {
  candidateId: string;
  candidateName: string;
  files: Array<{ filename: string; buffer: Buffer; mimeType: string }>;
};

@Injectable()
export class GradeAssistService {
  private readonly logger = new Logger(GradeAssistService.name);

  constructor(
    private readonly classroom: TeacherClassroomService,
    private readonly corrector: CorrectorService,
  ) {}

  async assertClassAccess(userId: string, classId: string): Promise<void> {
    await this.classroom.getAccessibleClass(userId, classId);
  }

  async health(): Promise<unknown> {
    return this.corrector.health();
  }

  assertQuestionPaperFile(file: Express.Multer.File): void {
    if (!file?.buffer?.length) {
      throw new BadRequestException('Question paper file is required.');
    }
    this.assertUploadFile(file.buffer, file.mimetype, file.originalname);
  }

  async *streamExtractQuestions(
    userId: string,
    classId: string,
    file: Express.Multer.File,
  ): AsyncGenerator<string> {
    const classRoom = await this.classroom.getAccessibleClass(userId, classId);
    this.assertQuestionPaperFile(file);

    yield* this.corrector.streamExtractQuestions(
      {
        buffer: file.buffer,
        mimeType: file.mimetype,
        filename: file.originalname || 'question-paper',
      },
      correctorSubject(classRoom.subject),
    );
  }

  parseMarkRequest(body: Record<string, unknown>, files: Express.Multer.File[]): {
    setup: CorrectorGradingSetup;
    candidates: GradeAssistCandidateInput[];
  } {
    const setupRaw = body.setup;
    const candidatesRaw = body.candidates;
    if (typeof setupRaw !== 'string' || typeof candidatesRaw !== 'string') {
      throw new BadRequestException('setup and candidates form fields are required.');
    }

    let setup: CorrectorGradingSetup;
    let candidatesMeta: Array<{ candidateId: string; candidateName: string }>;
    try {
      setup = JSON.parse(setupRaw) as CorrectorGradingSetup;
      candidatesMeta = JSON.parse(candidatesRaw) as Array<{ candidateId: string; candidateName: string }>;
    } catch {
      throw new BadRequestException('Invalid setup or candidates JSON.');
    }

    if (!setup?.questions?.length || !setup?.marks?.length) {
      throw new BadRequestException('Grading setup must include questions and marks.');
    }
    if (!Array.isArray(candidatesMeta) || !candidatesMeta.length) {
      throw new BadRequestException('At least one candidate is required.');
    }

    const filesByField = new Map<string, Express.Multer.File[]>();
    for (const upload of files ?? []) {
      const list = filesByField.get(upload.fieldname) ?? [];
      list.push(upload);
      filesByField.set(upload.fieldname, list);
    }

    const candidates: GradeAssistCandidateInput[] = candidatesMeta.map((candidate) => {
      const candidateId = String(candidate.candidateId ?? '').trim();
      const candidateName = String(candidate.candidateName ?? 'Student').trim() || 'Student';
      if (!candidateId) {
        throw new BadRequestException('Each candidate needs a candidateId.');
      }

      const uploads = filesByField.get(`answerSheet_${candidateId}`) ?? [];
      if (!uploads.length) {
        throw new BadRequestException(`Missing answer sheet for ${candidateName}.`);
      }

      const mappedFiles = uploads.map((upload) => {
        this.assertUploadFile(upload.buffer, upload.mimetype, upload.originalname);
        return {
          filename: upload.originalname || 'answer-sheet',
          buffer: upload.buffer,
          mimeType: upload.mimetype,
        };
      });

      return { candidateId, candidateName, files: mappedFiles };
    });

    return { setup, candidates };
  }

  async *streamMarkCandidates(
    userId: string,
    classId: string,
    body: Record<string, unknown>,
    files: Express.Multer.File[],
  ): AsyncGenerator<string> {
    const classRoom = await this.classroom.getAccessibleClass(userId, classId);
    const { setup, candidates } = this.parseMarkRequest(body, files);
    setup.subject = correctorSubject(classRoom.subject);
    if (setup.classLevel == null) {
      const fromClassroom = gradeLevelToClassNumber(classRoom.gradeLevel);
      if (fromClassroom != null) setup.classLevel = fromClassroom;
    }
    this.logger.log(
      `Grade assist mark stream for class=${classId} teacher=${userId} candidates=${candidates.length}`,
    );
    yield* this.corrector.streamMarkCandidatesBatch({ setup, candidates });
  }

  private assertUploadFile(buffer: Buffer, mimeType: string, fileName: string): void {
    if (buffer.length > MAX_BYTES) {
      throw new BadRequestException(
        `File too large. Maximum size is ${Math.round(MAX_BYTES / 1024 / 1024)} MB.`,
      );
    }

    const isPdf = mimeType === PDF_MIME || fileName.toLowerCase().endsWith('.pdf');
    if (!IMAGE_MIMES.has(mimeType) && !isPdf) {
      throw new BadRequestException('Unsupported file type. Upload a PDF or image (JPG, PNG, WEBP).');
    }
  }
}
