import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { BlobServiceClient } from '@azure/storage-blob';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { resolveLocalStorageRoots, resolvePrimaryLocalStorageRoot } from '../../common/utils/local-storage-path.util';

type StorageDriver = 'local' | 'azure-blob';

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
  private readonly logger = new Logger(StorageService.name);
  private readonly driver: StorageDriver;
  private readonly localDir: string;
  private readonly azureConnectionString: string;
  private readonly azureContainer: string;

  constructor(config: ConfigService) {
    this.driver = this.normalizeDriver(config.get<string>('storage.driver') ?? 'local');
    this.localDir = (config.get<string>('storage.localDir') ?? './uploads').trim();
    this.azureConnectionString = (config.get<string>('storage.azure.connectionString') ?? '').trim();
    this.azureContainer = (config.get<string>('storage.azure.container') ?? 'vedora-files').trim();

    if (this.driver === 'azure-blob' && !this.azureConnectionString) {
      throw new Error('STORAGE_DRIVER=azure-blob requires AZURE_STORAGE_CONNECTION_STRING.');
    }

    const env = config.get<string>('app.env') ?? process.env.NODE_ENV;
    if (env === 'production' && this.driver === 'local') {
      this.logger.warn('Using local file storage in production. Uploaded files require a persistent volume or Azure Blob storage.');
    }
  }

  async save(buffer: Buffer, key: string, options: SaveOptions = {}): Promise<SaveResult> {
    if (this.driver === 'azure-blob') {
      return this.saveToAzure(buffer, key, options);
    }
    return this.saveToLocal(buffer, key);
  }

  async readUrl(fileUrl: string, options: { fileName?: string | null; mimeType?: string | null } = {}): Promise<ReadResult> {
    const storageKey = this.storageKeyFromManagedUrl(fileUrl);
    if (storageKey) {
      return this.readStorageKey(storageKey, options);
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

  private normalizeDriver(driver: string): StorageDriver {
    const normalized = driver.trim().toLowerCase();
    if (normalized === 'azure' || normalized === 'azure_blob' || normalized === 'azureblob') return 'azure-blob';
    if (normalized === 'azure-blob' || normalized === 'local') return normalized;
    throw new Error(`Unsupported STORAGE_DRIVER "${driver}". Use "local" or "azure-blob".`);
  }

  private async readStorageKey(key: string, options: { fileName?: string | null; mimeType?: string | null }): Promise<ReadResult> {
    if (this.driver === 'azure-blob') {
      try {
        return await this.readAzureKey(key, options);
      } catch (azureError) {
        try {
          return await this.readLocalKey(key, options);
        } catch {
          throw azureError;
        }
      }
    }

    return this.readLocalKey(key, options);
  }

  private async saveToAzure(buffer: Buffer, key: string, options: SaveOptions): Promise<SaveResult> {
    const normalizedKey = this.cleanStorageKey(key);
    const service = BlobServiceClient.fromConnectionString(this.azureConnectionString);
    const container = service.getContainerClient(this.azureContainer);
    await container.createIfNotExists();

    const client = container.getBlockBlobClient(normalizedKey);
    await client.uploadData(buffer, {
      blobHTTPHeaders: options.contentType ? { blobContentType: options.contentType } : undefined,
    });

    return {
      key: normalizedKey,
      sizeBytes: buffer.byteLength,
      url: `/uploads/${normalizedKey.replace(/\\/g, '/')}`,
    };
  }

  private async readAzureKey(key: string, options: { fileName?: string | null; mimeType?: string | null }): Promise<ReadResult> {
    const normalizedKey = this.cleanStorageKey(key);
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
    const normalizedKey = this.cleanStorageKey(key);
    const absolutePath = path.resolve(resolvePrimaryLocalStorageRoot(this.localDir), normalizedKey);
    await fs.mkdir(path.dirname(absolutePath), { recursive: true });
    await fs.writeFile(absolutePath, buffer);

    return {
      key: normalizedKey,
      sizeBytes: buffer.byteLength,
      url: `/uploads/${normalizedKey.replace(/\\/g, '/')}`,
    };
  }

  private async readLocalKey(key: string, options: { fileName?: string | null; mimeType?: string | null }): Promise<ReadResult> {
    const safePath = this.cleanStorageKey(key);
    const roots = resolveLocalStorageRoots(this.localDir);

    let lastError: unknown;
    for (const root of roots) {
      const absolutePath = path.resolve(root, safePath);
      const relativeToRoot = path.relative(root, absolutePath);
      if (relativeToRoot.startsWith('..') || path.isAbsolute(relativeToRoot)) continue;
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

  private storageKeyFromManagedUrl(fileUrl: string): string | null {
    const value = fileUrl.trim();
    if (!value) return null;

    const key = this.storageKeyFromManagedPath(value);
    if (key) return key;

    if (!this.hasUrlScheme(value) && !value.startsWith('//')) {
      return this.cleanStorageKey(value);
    }

    try {
      const parsed = new URL(value);
      return this.storageKeyFromManagedPath(parsed.pathname);
    } catch {
      return null;
    }
  }

  private storageKeyFromManagedPath(value: string): string | null {
    if (value.startsWith('/uploads/')) {
      return this.cleanStorageKey(value.slice('/uploads/'.length));
    }
    if (value.startsWith('/api/v1/files/')) {
      return this.cleanStorageKey(value.slice('/api/v1/files/'.length));
    }
    return null;
  }

  private cleanStorageKey(key: string): string {
    let decoded = key;
    try {
      decoded = decodeURIComponent(key);
    } catch {
      // Keep the original value if a legacy URL contains malformed escapes.
    }
    return decoded.replace(/\\/g, '/').replace(/\.\./g, '').replace(/^\/+/, '');
  }

  private hasUrlScheme(value: string): boolean {
    return /^[a-zA-Z][a-zA-Z\d+.-]*:/.test(value);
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
