import { ServiceUnavailableException } from '@nestjs/common';
import { WorksheetAiEditService } from './worksheet-ai-edit.service';

const duplicatedBody = `((a)) Derive the expression for the magnetic field (near its centre) due to an air-filled long solenoid carrying a current I and having n number of turns per unit length.
((b)) A charged particle moving with velocity $\\vec{v}$ enters a region of uniform magnetic field $\\vec{B}$. The force acting on it is non-zero. Would the particle gain any energy ? Explain.
((b)) A charged particle moving with velocity $\\vec{v}$ enters a region of uniform magnetic field $\\vec{B}$. The force acting on it is non-zero. Would the particle gain any energy ? Explain.`;

const cleanedBody = `((a)) Derive the expression for the magnetic field (near its centre) due to an air-filled long solenoid carrying a current I and having n number of turns per unit length.
((b)) A charged particle moving with velocity $\\vec{v}$ enters a region of uniform magnetic field $\\vec{B}$. The force acting on it is non-zero. Would the particle gain any energy ? Explain.`;

const current = {
  id: 'q1',
  body: duplicatedBody,
  questionType: 'long_answer',
  marks: 5,
};

function makeService(generateText: jest.Mock) {
  return new WorksheetAiEditService(
    { generateText } as never,
    { isReady: () => true, configurationMessage: () => '' } as never,
  );
}

describe('WorksheetAiEditService.suggestEdit', () => {
  it('maps empty LLM text to 503 with a non-empty message', async () => {
    const generateText = jest.fn().mockResolvedValue({ text: '', inputTokens: 12, outputTokens: 0 });
    const service = makeService(generateText);

    await expect(
      service.suggestEdit({
        current,
        instruction: 'Part b is written two times',
        userId: 'teacher-1',
        subject: 'physics',
      }),
    ).rejects.toMatchObject({
      constructor: ServiceUnavailableException,
      message: expect.stringMatching(/empty/i),
    });
    expect(generateText).toHaveBeenCalledWith(
      expect.objectContaining({ maxTokens: 4000, jsonObject: true }),
      expect.objectContaining({ allowStale: false }),
    );
  });

  it('applies a duplicate-part-b body change', async () => {
    const generateText = jest.fn().mockResolvedValue({
      text: JSON.stringify({
        body: cleanedBody,
        options: null,
        correctOption: null,
        answer: '',
        solutionSteps: [],
        rationale: 'Removed the duplicated part (b).',
      }),
      inputTokens: 40,
      outputTokens: 120,
    });
    const service = makeService(generateText);

    const result = await service.suggestEdit({
      current,
      instruction: 'Part b is written two times',
      userId: 'teacher-1',
      subject: 'physics',
    });

    expect(result.suggested.body).toBe(cleanedBody);
    expect(result.suggested.body.match(/\(\(b\)\)/g)).toHaveLength(1);
    expect(result.rationale).toMatch(/duplicated/i);
  });

  it('requests a larger token budget for Correct Print', async () => {
    const generateText = jest.fn().mockResolvedValue({
      text: JSON.stringify({
        body: cleanedBody,
        rationale: 'Repaired LaTeX for print.',
      }),
      inputTokens: 40,
      outputTokens: 80,
    });
    const service = makeService(generateText);

    await service.suggestEdit({
      current,
      instruction: 'correct-print',
      userId: 'teacher-1',
      subject: 'physics',
    });

    expect(generateText).toHaveBeenCalledWith(
      expect.objectContaining({ maxTokens: 6000 }),
      expect.anything(),
    );
  });
});
