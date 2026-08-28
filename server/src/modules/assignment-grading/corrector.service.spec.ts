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
      .mockResolvedValueOnce({
        ok: false,
        status: 502,
        statusText: 'Bad Gateway',
        text: async () =>
          'upstream connect error or disconnect/reset before headers. reset reason: connection termination',
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify({ text: 'Q1: 42', rawText: 'Q1: 42', latex: '', stems: [] }),
      });
    global.fetch = fetchMock as typeof fetch;

    const result = await postOcr(service());

    expect(result.text).toBe('Q1: 42');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain('/corrector/homework/ocr');
    expect(String(fetchMock.mock.calls[1]?.[0])).toContain('/corrector/homework/ocr');
  });

  it('does not retry a non-transport error', async () => {
    const fetchMock = jest.fn().mockResolvedValue({
      ok: false,
      status: 400,
      statusText: 'Bad Request',
      text: async () => JSON.stringify({ error: 'Answer sheet expands to 99 page(s)' }),
    });
    global.fetch = fetchMock as typeof fetch;

    await expect(postOcr(service())).rejects.toThrow(/99 page/);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('retries on the exact status text Bad Gateway then succeeds', async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce({
        ok: false,
        status: 502,
        statusText: 'Bad Gateway',
        text: async () => 'Bad Gateway',
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify({ text: 'Q1: 7', rawText: 'Q1: 7', latex: '', stems: [] }),
      });
    global.fetch = fetchMock as typeof fetch;

    const result = await postOcr(service());

    expect(result.text).toBe('Q1: 7');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('uses the dedicated OCR stage timeout for homework OCR', async () => {
    const instance = service();
    const spy = jest.spyOn(instance as any, 'postJson').mockResolvedValue({
      text: 'Q1: 1',
      rawText: 'Q1: 1',
      latex: '',
      stems: [],
    });
    await postOcr(instance);
    expect(spy).toHaveBeenCalledWith(
      '/corrector/homework/ocr',
      expect.anything(),
      expect.objectContaining({ isMultipart: true, timeoutMs: 48_000 }),
    );
  });
});
