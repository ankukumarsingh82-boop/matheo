import { of, firstValueFrom } from 'rxjs';
import { StreamableFile } from '@nestjs/common';
import { TransformInterceptor } from './transform.interceptor';

describe('TransformInterceptor', () => {
  const interceptor = new TransformInterceptor();

  const run = async (data: unknown) =>
    firstValueFrom(
      interceptor.intercept({} as never, { handle: () => of(data) } as never),
    );

  it('wraps plain objects in { data }', async () => {
    await expect(run({ ok: true })).resolves.toEqual({ data: { ok: true } });
  });

  it('passes StreamableFile through unchanged', async () => {
    const file = new StreamableFile(Buffer.from('%PDF'), {
      type: 'application/pdf',
      disposition: 'inline; filename="x.pdf"',
    });
    await expect(run(file)).resolves.toBe(file);
  });

  it('passes Buffer and Uint8Array through unchanged', async () => {
    const buf = Buffer.from([1, 2, 3]);
    const u8 = new Uint8Array([4, 5, 6]);
    await expect(run(buf)).resolves.toBe(buf);
    await expect(run(u8)).resolves.toBe(u8);
  });
});
