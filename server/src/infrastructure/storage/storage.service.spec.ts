import { Test } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { StorageService } from './storage.service';

describe('StorageService', () => {
  let storage: StorageService;
  let tempDir: string;

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'matheo-storage-'));
    const moduleRef = await Test.createTestingModule({
      providers: [
        StorageService,
        {
          provide: ConfigService,
          useValue: {
            get: (key: string) => {
              if (key === 'storage.driver') return 'local';
              if (key === 'storage.localDir') return tempDir;
              return '';
            },
          },
        },
      ],
    }).compile();

    storage = moduleRef.get(StorageService);
  });

  afterEach(async () => {
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  it('saves and reads local files by key', async () => {
    const saved = await storage.save(Buffer.from('answer-sheet'), 'student-submissions/test.pdf', {
      contentType: 'application/pdf',
    });

    expect(saved.url).toBe('/uploads/student-submissions/test.pdf');

    const read = await storage.read(saved.key);
    expect(read.buffer.toString()).toBe('answer-sheet');
  });

  it('resolves /uploads URLs to keys', () => {
    expect(storage.resolveKey('/uploads/student-submissions/test.pdf')).toBe('student-submissions/test.pdf');
  });

  it('resolves azure blob URLs to keys', () => {
    expect(
      storage.resolveKey(
        'https://mathemafilesprod01.blob.core.windows.net/vedora-files/student-submissions/class/a.pdf',
      ),
    ).toBe('student-submissions/class/a.pdf');
  });

  it('returns stable public paths for blob URLs', () => {
    expect(
      storage.publicPath(
        'https://mathemafilesprod01.blob.core.windows.net/vedora-files/teacher-classroom/c1/worksheets/u1/file.pdf',
      ),
    ).toBe('/uploads/teacher-classroom/c1/worksheets/u1/file.pdf');
  });
});
