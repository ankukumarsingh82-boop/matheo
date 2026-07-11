import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { BlobServiceClient } from '@azure/storage-blob';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { resolveLocalStorageRoots, resolvePrimaryLocalStorageRoot } from '../../common/utils/local-storage-path.util';

type SaveOptions = {
  contentType?: string;
};

type SaveResult = {
  key: string;
  sizeBytes: number;
  url: string;
};

type ReadResult = {
  buffer: Buffer;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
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

  async readUrl(fileUrl: string, options: { fileName?: string | null; mimeType?: string | null } = {}): Promise<ReadResult> {
    if (fileUrl.startsWith('/uploads/')) {
      try {
        return await this.readLocalUrl(fileUrl, options);
      } catch (error) {
        if (this.driver !== 'azure-blob' || !this.azureConnectionString) throw error;
        const safePath = fileUrl.slice('/uploads/'.length).replace(/\.\./g, '').replace(/^\/+/, '');
        return this.readAzureKey(safePath, options);
      }
    }

    const response = await fetch(fileUrl);
    if (!response.ok) {
      throw new Error(`Could not read stored file (${response.status})`);
    }
    const arrayBuffer = await response.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);
    return {
      buffer,
      fileName: options.fileName ?? this.fileNameFromUrl(fileUrl),
      mimeType: options.mimeType ?? response.headers.get('content-type') ?? this.mimeTypeFromFileName(fileUrl),
      sizeBytes: buffer.byteLength,
    };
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
      url: `/uploads/${key.replace(/\\/g, '/')}`,
    };
  }

  private async readAzureKey(key: string, options: { fileName?: string | null; mimeType?: string | null }): Promise<ReadResult> {
    const normalizedKey = key.replace(/^\/+/, '');
    const service = BlobServiceClient.fromConnectionString(this.azureConnectionString);
    const container = service.getContainerClient(this.azureContainer);
    const client = container.getBlockBlobClient(normalizedKey);
    const [buffer, properties] = await Promise.all([
      client.downloadToBuffer(),
      client.getProperties(),
    ]);

    return {
      buffer,
      fileName: options.fileName ?? path.basename(normalizedKey),
      mimeType: options.mimeType ?? properties.contentType ?? this.mimeTypeFromFileName(normalizedKey),
      sizeBytes: buffer.byteLength,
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

  private async readLocalUrl(fileUrl: string, options: { fileName?: string | null; mimeType?: string | null }): Promise<ReadResult> {
    const safePath = fileUrl.slice('/uploads/'.length).replace(/\.\./g, '').replace(/^\/+/, '');
    const roots = resolveLocalStorageRoots(this.localDir);

    let lastError: unknown;
    for (const root of roots) {
      const absolutePath = path.resolve(root, safePath);
      if (!absolutePath.startsWith(root)) continue;
      try {
        const buffer = await fs.readFile(absolutePath);
        return {
          buffer,
          fileName: options.fileName ?? path.basename(safePath),
          mimeType: options.mimeType ?? this.mimeTypeFromFileName(safePath),
          sizeBytes: buffer.byteLength,
        };
      } catch (error) {
        lastError = error;
      }
    }
    throw lastError instanceof Error ? lastError : new Error('Could not read stored file');
  }

  private fileNameFromUrl(fileUrl: string) {
    try {
      const parsed = new URL(fileUrl);
      return path.basename(parsed.pathname) || 'worksheet-file';
    } catch {
      return path.basename(fileUrl) || 'worksheet-file';
    }
  }

  private mimeTypeFromFileName(fileName: string) {
    const extension = path.extname(fileName).toLowerCase();
    if (extension === '.pdf') return 'application/pdf';
    if (extension === '.png') return 'image/png';
    if (extension === '.jpg' || extension === '.jpeg') return 'image/jpeg';
    if (extension === '.webp') return 'image/webp';
    return 'application/octet-stream';
  }
}
