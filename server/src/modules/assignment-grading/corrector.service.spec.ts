import { ConfigService } from '@nestjs/config';
import { CorrectorService } from './corrector.service';

describe('CorrectorService homework OCR retry', () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  function service() {
    return new CorrectorService(
      new ConfigService({
        corrector: {
          url: 'http://corrector.test',
          timeoutMs: 60_000,
          stageTimeoutMs: 60_000,
          ocrStageTimeoutMs: 48_000,
          ocrRetryDelaysMs: [0, 0, 0],
        },
      }),
    );
  }

  function jsonResponse(body: unknown, status = 200) {
    return {
      ok: status >= 200 && status < 300,
      status,
      statusText: status === 502 ? 'Bad Gateway' : 'OK',
      headers: { get: (name: string) => (name === 'content-type' ? 'application/json' : null) },
      text: async () => (typeof body === 'string' ? body : JSON.stringify(body)),
    };
  }

  function ndjsonResponse(lines: string[]) {
    const payload = `${lines.join('\n')}\n`;
    return {
      ok: true,
      status: 200,
      statusText: 'OK',
      headers: {
        get: (name: string) =>
          name === 'content-type' ? 'application/x-ndjson; charset=utf-8' : null,
      },
      body: new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new TextEncoder().encode(payload));
          controller.close();
        },
      }),
    };
  }

  async function postOcr(instance: CorrectorService) {
    return (
      instance as unknown as {
        postHomeworkOcr: (
          files: Array<{ filename: string; buffer: Buffer; mimeType: string }>,
          setup: { questions: unknown[]; marks: unknown[] },
        ) => Promise<{ text: string }>;
      }
    ).postHomeworkOcr(
      [{ filename: 'sheet.pdf', buffer: Buffer.from('%PDF-1.4'), mimeType: 'application/pdf' }],
      { questions: [], marks: [] },
    );
  }

  it('retries once on Envoy 502 then succeeds', async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce(
        jsonResponse(
          'upstream connect error or disconnect/reset before headers. reset reason: connection termination',
          502,
        ),
      )
      .mockResolvedValueOnce(jsonResponse({ text: 'Q1: 42', rawText: 'Q1: 42', latex: '', stems: [] }));
    global.fetch = fetchMock as typeof fetch;

    const result = await postOcr(service());

    expect(result.text).toBe('Q1: 42');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain('/corrector/homework/ocr');
    expect(String(fetchMock.mock.calls[1]?.[0])).toContain('/corrector/homework/ocr');
  });

  it('does not retry a non-transport error', async () => {
    const fetchMock = jest.fn().mockResolvedValue(
      jsonResponse({ error: 'Answer sheet expands to 99 page(s)' }, 400),
    );
    global.fetch = fetchMock as typeof fetch;

    await expect(postOcr(service())).rejects.toThrow(/99 page/);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('retries on the exact status text Bad Gateway then succeeds', async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce(jsonResponse('Bad Gateway', 502))
      .mockResolvedValueOnce(jsonResponse({ text: 'Q1: 7', rawText: 'Q1: 7', latex: '', stems: [] }));
    global.fetch = fetchMock as typeof fetch;

    const result = await postOcr(service());

    expect(result.text).toBe('Q1: 7');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('parses streamed OCR progress and the final ocr_result event', async () => {
    const fetchMock = jest.fn().mockResolvedValue(
      ndjsonResponse([
        JSON.stringify({
          type: 'heartbeat',
          node: 'ocr_answer_sheet',
          stage: 'Reading your answer sheet (OCR)… 1/2',
        }),
        JSON.stringify({
          type: 'ocr_result',
          data: { text: 'Q1: 9', rawText: 'Q1: 9', latex: '', stems: [] },
        }),
      ]),
    );
    global.fetch = fetchMock as typeof fetch;

    const events: Array<{ type?: string; stage?: string }> = [];
    const instance = service();
    const result = await (
      instance as unknown as {
        postHomeworkOcr: (
          files: Array<{ filename: string; buffer: Buffer; mimeType: string }>,
          setup: { questions: unknown[]; marks: unknown[] },
          onEvent?: (event: { type?: string; stage?: string }) => void,
        ) => Promise<{ text: string }>;
      }
    ).postHomeworkOcr(
      [{ filename: 'sheet.pdf', buffer: Buffer.from('%PDF-1.4'), mimeType: 'application/pdf' }],
      { questions: [], marks: [] },
      (event) => {
        events.push(event);
      },
    );

    expect(result.text).toBe('Q1: 9');
    expect(events.some((event) => event.stage?.includes('1/2'))).toBe(true);
    const form = fetchMock.mock.calls[0]?.[1]?.body as FormData;
    expect(form.get('stream')).toBe('true');
  });

  it('includes subject and classLevel on the homework OCR setup payload', async () => {
    const fetchMock = jest.fn().mockResolvedValue(
      jsonResponse({ text: 'Q1', rawText: 'Q1', latex: '', stems: [] }),
    );
    global.fetch = fetchMock as typeof fetch;

    await (
      service() as unknown as {
        postHomeworkOcr: (
          files: Array<{ filename: string; buffer: Buffer; mimeType: string }>,
          setup: { questions: unknown[]; marks: unknown[]; subject?: string; classLevel?: number },
        ) => Promise<{ text: string }>;
      }
    ).postHomeworkOcr(
      [{ filename: 'sheet.pdf', buffer: Buffer.from('%PDF-1.4'), mimeType: 'application/pdf' }],
      { questions: [], marks: [], subject: 'physics', classLevel: 12 },
    );

    const form = fetchMock.mock.calls[0]?.[1]?.body as FormData;
    const setup = JSON.parse(String(form.get('setup')));
    expect(setup.subject).toBe('physics');
    expect(setup.classLevel).toBe(12);
  });

  it('includes subject on the homework extract payload', async () => {
    const fetchMock = jest.fn().mockResolvedValue(
      jsonResponse({ items: [{ questionNumber: '1' }], slices: {} }),
    );
    global.fetch = fetchMock as typeof fetch;

    await (
      service() as unknown as {
        postHomeworkExtract: (
          setup: {
            questions: Array<{ questionNumber: string; questionLabel: string; question: string }>;
            marks: Array<{ questionNumber: string; maxMarks: number }>;
            subject?: string;
          },
          ocrText: string,
        ) => Promise<unknown>;
      }
    ).postHomeworkExtract(
      {
        questions: [{ questionNumber: '1', questionLabel: 'Q1', question: 'Find g' }],
        marks: [{ questionNumber: '1', maxMarks: 2 }],
        subject: 'science',
      },
      'student work',
    );

    const body = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body));
    expect(body.setup.subject).toBe('science');
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain('/corrector/homework/extract');
  });
});
