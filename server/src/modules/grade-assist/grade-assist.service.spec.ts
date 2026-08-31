import { GradeAssistService } from './grade-assist.service';
import type { CorrectorService } from '../assignment-grading/corrector.service';
import type { TeacherClassroomService } from '../teacher-classroom/teacher-classroom.service';

function pngUpload(fieldname: string): Express.Multer.File {
  return {
    fieldname,
    originalname: 'sheet.png',
    mimetype: 'image/png',
    buffer: Buffer.from('png'),
    size: 3,
  } as Express.Multer.File;
}

describe('GradeAssistService mark subject stamp', () => {
  it('stamps the physics pack on mark setup for Physics and Science classes', async () => {
    for (const subject of ['physics', 'science'] as const) {
      const captured: Array<{ subject?: string; classLevel?: number }> = [];
      const classroom = {
        getAccessibleClass: jest.fn().mockResolvedValue({
          subject,
          gradeLevel: subject === 'science' ? 'CLASS_10' : 'CLASS_12',
        }),
      };
      const corrector = {
        streamMarkCandidatesBatch: jest.fn(async function* (input: { setup: { subject?: string; classLevel?: number } }) {
          captured.push(input.setup);
        }),
      };
      const service = new GradeAssistService(
        classroom as unknown as TeacherClassroomService,
        corrector as unknown as CorrectorService,
      );
      const gen = service.streamMarkCandidates(
        'teacher-1',
        'class-1',
        {
          setup: JSON.stringify({
            questions: [{ questionNumber: '1', questionLabel: 'Q1', question: 'Find g' }],
            marks: [{ questionNumber: '1', maxMarks: 1 }],
          }),
          candidates: JSON.stringify([{ candidateId: 'c1', candidateName: 'Asha' }]),
        },
        [pngUpload('answerSheet_c1')],
      );
      for await (const _line of gen) {
        // drain
      }
      expect(captured[0]?.subject).toBe('physics');
      expect(captured[0]?.classLevel).toBe(subject === 'science' ? 10 : 12);
    }
  });

  it('keeps maths as the pack subject for a maths class', async () => {
    const captured: Array<{ subject?: string }> = [];
    const classroom = {
      getAccessibleClass: jest.fn().mockResolvedValue({
        subject: 'math',
        gradeLevel: 'CLASS_10',
      }),
    };
    const corrector = {
      streamMarkCandidatesBatch: jest.fn(async function* (input: { setup: { subject?: string } }) {
        captured.push(input.setup);
      }),
    };
    const service = new GradeAssistService(
      classroom as unknown as TeacherClassroomService,
      corrector as unknown as CorrectorService,
    );
    const gen = service.streamMarkCandidates(
      'teacher-1',
      'class-1',
      {
        setup: JSON.stringify({
          questions: [{ questionNumber: '1', questionLabel: 'Q1', question: 'Solve x' }],
          marks: [{ questionNumber: '1', maxMarks: 1 }],
        }),
        candidates: JSON.stringify([{ candidateId: 'c1', candidateName: 'Asha' }]),
      },
      [pngUpload('answerSheet_c1')],
    );
    for await (const _line of gen) {
      // drain
    }
    expect(captured[0]?.subject).toBe('math');
  });
});
