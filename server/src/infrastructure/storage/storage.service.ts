import { Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { BlobServiceClient } from '@azure/storage-blob';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';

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
  contentType?: string;
  key: string;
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
    this.azureContainer = config.get<string>('storage.azure.container') || 'vedora-files';
  }

  getDriver(): string {
    return this.driver;
  }

  resolveKey(fileUrlOrKey: string | null | undefined): string | null {
    if (!fileUrlOrKey) return null;
    const trimmed = fileUrlOrKey.trim();
    if (!trimmed) return null;

    if (trimmed.startsWith('/uploads/')) {
      return trimmed.slice('/uploads/'.length).replace(/^\/+/, '');
    }

    if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
      try {
        const parsed = new URL(trimmed);
        const parts = parsed.pathname.split('/').filter(Boolean);
        const containerIndex = parts.findIndex((part) => part === this.azureContainer);
        if (containerIndex >= 0 && containerIndex < parts.length - 1) {
          return decodeURIComponent(parts.slice(containerIndex + 1).join('/'));
        }
        return decodeURIComponent(parts.slice(-1)[0] ?? '');
      } catch {
        return null;
      }
    }

    return trimmed.replace(/^\/+/, '');
  }

  /** Stable app-relative path for clients; never expose raw Azure blob URLs. */
  publicPath(fileUrlOrKey: string | null | undefined): string | null {
    const key = this.resolveKey(fileUrlOrKey);
    if (!key) return null;
    return `/uploads/${key.replace(/\\/g, '/')}`;
  }

  async save(buffer: Buffer, key: string, options: SaveOptions = {}): Promise<SaveResult> {
    if (this.driver === 'azure-blob' && this.azureConnectionString) {
      return this.saveToAzure(buffer, key, options);
    }
    return this.saveToLocal(buffer, key);
  }

  async read(fileUrlOrKey: string): Promise<ReadResult> {
    const key = this.resolveKey(fileUrlOrKey);
    if (!key) throw new NotFoundException('Invalid file reference');

    if (this.driver === 'azure-blob' && this.azureConnectionString) {
      return this.readFromAzure(key);
    }
    return this.readFromLocal(key);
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

  private async saveToLocal(buffer: Buffer, key: string): Promise<SaveResult> {
    const normalizedKey = key.replace(/^\/+/, '');
    const absolutePath = path.resolve(process.cwd(), this.localDir, normalizedKey);
    await fs.mkdir(path.dirname(absolutePath), { recursive: true });
    await fs.writeFile(absolutePath, buffer);

    return {
      key: normalizedKey,
      sizeBytes: buffer.byteLength,
      url: `/uploads/${normalizedKey.replace(/\\/g, '/')}`,
    };
  }

  private async readFromAzure(key: string): Promise<ReadResult> {
    const service = BlobServiceClient.fromConnectionString(this.azureConnectionString);
    const container = service.getContainerClient(this.azureContainer);
    const client = container.getBlockBlobClient(key);
    const exists = await client.exists();
    if (!exists) throw new NotFoundException('File not found');

    const download = await client.download();
    const chunks: Buffer[] = [];
    if (download.readableStreamBody) {
      for await (const chunk of download.readableStreamBody) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      }
    }
    return {
      key,
      buffer: Buffer.concat(chunks),
      contentType: download.contentType ?? undefined,
    };
  }

  private async readFromLocal(key: string): Promise<ReadResult> {
    const normalizedKey = key.replace(/^\/+/, '');
    const absolutePath = path.resolve(process.cwd(), this.localDir, normalizedKey);
    const uploadRoot = path.resolve(process.cwd(), this.localDir);
    if (!absolutePath.startsWith(uploadRoot)) {
      throw new NotFoundException('File not found');
    }

    try {
      const buffer = await fs.readFile(absolutePath);
      return { key: normalizedKey, buffer };
    } catch {
      throw new NotFoundException('File not found');
    }
  }
}
