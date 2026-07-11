import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { StorageService } from './storage.service';

function config(values: Record<string, string | undefined>) {
  return {
    get: jest.fn((key: string) => values[key]),
  } as any;
}

describe('StorageService', () => {
  let tmpDir: string | null = null;

  afterEach(async () => {
    if (tmpDir) {
      await fs.rm(tmpDir, { recursive: true, force: true });
      tmpDir = null;
    }
  });

  it('reads managed upload and file-proxy URLs from local storage', async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'storage-service-'));
    const fileKey = 'teacher-classroom/class-1/worksheets/teacher-1/worksheet.pdf';
    await fs.mkdir(path.dirname(path.join(tmpDir, fileKey)), { recursive: true });
    await fs.writeFile(path.join(tmpDir, fileKey), Buffer.from('pdf-content'));

    const service = new StorageService(config({
      'storage.driver': 'local',
      'storage.localDir': tmpDir,
    }));

    const uploadUrl = await service.readUrl(`/uploads/${fileKey}`);
    const proxyUrl = await service.readUrl(`/api/v1/files/${fileKey}`);

    expect(uploadUrl.buffer.toString()).toBe('pdf-content');
    expect(proxyUrl.buffer.toString()).toBe('pdf-content');
    expect(proxyUrl.fileName).toBe('worksheet.pdf');
    expect(proxyUrl.mimeType).toBe('application/pdf');
  });

  it('fails fast when Azure Blob storage is selected without a connection string', () => {
    expect(() => new StorageService(config({
      'storage.driver': 'azure-blob',
      'storage.azure.connectionString': '',
    }))).toThrow('STORAGE_DRIVER=azure-blob requires AZURE_STORAGE_CONNECTION_STRING.');
  });
});
