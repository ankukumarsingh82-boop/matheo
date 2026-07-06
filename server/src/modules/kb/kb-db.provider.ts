import { Injectable, Logger, OnModuleDestroy, OnModuleInit, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Pool, type PoolConfig, type QueryResultRow } from 'pg';

@Injectable()
export class KbDbProvider implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(KbDbProvider.name);
  private pool: Pool | null = null;

  constructor(private readonly config: ConfigService) {}

  isEnabled(): boolean {
    return this.config.get<boolean>('kbDatabase.enabled') === true;
  }

  getPool(): Pool {
    if (!this.isEnabled()) {
      throw new Error('KB_DATABASE_URL is not configured');
    }
    if (!this.pool) {
      const connectionString = this.config.get<string>('kbDatabase.url') ?? '';
      const config: PoolConfig = {
        connectionString: this.requiresTls(connectionString)
          ? connectionString.replace(/[?&]sslmode=[^&]*/gi, '').replace(/\?$/, '')
          : connectionString,
        max: 5,
        idleTimeoutMillis: 30_000,
        connectionTimeoutMillis: 10_000,
        application_name: 'matheo-kb-readonly',
      };
      if (this.requiresTls(connectionString)) {
        config.ssl = { rejectUnauthorized: false };
      }
      this.pool = new Pool(config);
      this.pool.on('error', (error) => {
        this.logger.error(`KB pool error: ${error.message}`);
      });
    }
    return this.pool;
  }

  async query<T extends QueryResultRow = QueryResultRow>(text: string, params: unknown[] = []): Promise<T[]> {
    try {
      const result = await this.getPool().query<T>(text, params);
      return result.rows;
    } catch (error) {
      throw this.toConnectionError(error);
    }
  }

  async onModuleInit() {
    if (!this.isEnabled()) {
      this.logger.warn('KB_DATABASE_URL is not set — Quick Worksheet question bank is disabled');
      return;
    }
    try {
      const [{ count }] = await this.query<{ count: string }>('SELECT COUNT(*)::text AS count FROM questions');
      this.logger.log(`KB database connected (${count} questions)`);
    } catch (error) {
      const message = error instanceof ServiceUnavailableException
        ? (error.getResponse() as { message?: string }).message ?? error.message
        : error instanceof Error
          ? error.message
          : 'unknown error';
      this.logger.error(`KB database connection failed: ${message}`);
    }
  }

  async onModuleDestroy() {
    if (this.pool) {
      await this.pool.end();
      this.pool = null;
    }
  }

  private toConnectionError(error: unknown): unknown {
    const err = error as NodeJS.ErrnoException & { hostname?: string; code?: string };
    if (err?.code === 'ENOTFOUND') {
      return new ServiceUnavailableException(
        `Cannot reach the question bank database (${err.hostname ?? 'host not found'}). ` +
          'Update KB_DATABASE_URL to the Session pooler string from Supabase (Project Settings → Database) and ensure the project is not paused.',
      );
    }
    if (err?.code === 'ECONNREFUSED' || err?.code === 'ETIMEDOUT') {
      return new ServiceUnavailableException(
        'Cannot connect to the question bank database. Check KB_DATABASE_URL and that your Supabase project is active.',
      );
    }
    if (err?.code === '28P01') {
      return new ServiceUnavailableException(
        'Question bank database authentication failed. Check the password in KB_DATABASE_URL.',
      );
    }
    if (typeof err?.code === 'string' && /^[0-9A-Z]{5}$/.test(err.code)) {
      return new ServiceUnavailableException(
        `Question bank database error (${err.code}): ${err.message ?? 'query failed'}`,
      );
    }
    return error;
  }

  private requiresTls(connectionString: string): boolean {
    if (!connectionString || /localhost|127\.0\.0\.1/.test(connectionString)) {
      return false;
    }
    return (
      /sslmode=(require|verify-full|verify-ca|prefer)/i.test(connectionString) ||
      /supabase\.co|neon\.tech|render\.com|amazonaws\.com/i.test(connectionString)
    );
  }
}
