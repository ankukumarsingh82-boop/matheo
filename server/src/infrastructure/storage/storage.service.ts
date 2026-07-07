import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { BlobServiceClient } from '@azure/storage-blob';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { resolvePrimaryLocalStorageRoot } from '../../common/utils/local-storage-path.util';

type SaveOptions = {
  contentType?: string;
};

type SaveResult = {
  key: string;
  sizeBytes: number;
  url: string;
};

@Injectable()
export class StorageService {
  private readonly driver: string;
  private readonly localDir: string;
  private readonly azureConnectionString: string;
  private readonly azureContainer: string;

  constructor(config: ConfigService) {
    this.driver = config.get<string>('storage.driver') ?? 'local';
    this.localDir = config.get<string>('storage.localDir') ?? './uploads';
    this.azureConnectionString = config.get<string>('storage.azure.connectionString') ?? '';
    this.azureContainer = config.get<string>('storage.azure.container') ?? 'vedora-files';
  }

  async save(buffer: Buffer, key: string, options: SaveOptions = {}): Promise<SaveResult> {
    if (this.driver === 'azure-blob' && this.azureConnectionString) {
      return this.saveToAzure(buffer, key, options);
    }
    return this.saveToLocal(buffer, key);
  }

  private async saveToAzure(buffer: Buffer, key: string, options: SaveOptions): Promise<SaveResult> {
    const service = BlobServiceClient.fromConnectionString(this.azureConnectionString);
    const container = service.getContainerClient(this.azureContainer);
    await container.createIfNotExists();

    const client = container.getBlockBlobClient(key);
    await client.uploadData(buffer, {
      blobHTTPHeaders: options.contentType ? { blobContentType: options.contentType } : undefined,
    });

    return {
      key,
      sizeBytes: buffer.byteLength,
      url: client.url,
    };
  }

  private async saveToLocal(buffer: Buffer, key: string): Promise<SaveResult> {
    const normalizedKey = key.replace(/^\/+/, '');
    const absolutePath = path.resolve(resolvePrimaryLocalStorageRoot(this.localDir), normalizedKey);
    await fs.mkdir(path.dirname(absolutePath), { recursive: true });
    await fs.writeFile(absolutePath, buffer);

    return {
      key: normalizedKey,
      sizeBytes: buffer.byteLength,
      url: `/uploads/${normalizedKey.replace(/\\/g, '/')}`,
    };
  }
}
