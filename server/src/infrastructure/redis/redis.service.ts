import { Injectable, OnModuleDestroy, OnModuleInit, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Redis, { Cluster } from 'ioredis';
import { createRedisClient, warnIfClusterModeMissing } from './redis-client.factory';

@Injectable()
export class RedisService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RedisService.name);
  private readonly client: Redis | Cluster;

  constructor(private readonly config: ConfigService) {
    if (process.env.REDIS_MOCK === 'true') {
      const RedisMock = require('ioredis-mock');
      const MockCtor = (RedisMock.default ?? RedisMock) as new () => Redis;
      this.client = new MockCtor();
      this.logger.log('Redis mock enabled');
    } else {
      this.client = createRedisClient(config);
    }
    this.client.on('connect', () => this.logger.log('Redis connected'));
    // Error logging is throttled inside createRedisClient — do not attach another
    // handler here (avoids double-logging and Jul-8-style Log Analytics storms).
    void this.client.connect().catch((error) => {
      this.logger.warn(`Redis initial connect deferred: ${(error as Error).message}`);
    });
  }

  onModuleInit(): void {
    warnIfClusterModeMissing(this.config);
  }

  private async safe<T>(fn: () => Promise<T>, fallback: T): Promise<T> {
    try {
      return await fn();
    } catch (error) {
      this.logger.warn(`Redis operation failed: ${(error as Error).message}`);
      return fallback;
    }
  }

  async get(key: string): Promise<string | null> {
    return this.safe(() => this.client.get(key), null);
  }

  async set(key: string, value: string, ttlSec?: number): Promise<void> {
    await this.safe(async () => {
      if (ttlSec) await this.client.set(key, value, 'EX', ttlSec);
      else await this.client.set(key, value);
    }, undefined);
  }

  async del(key: string): Promise<void> {
    await this.safe(() => this.client.del(key).then(() => undefined), undefined);
  }

  async incr(key: string): Promise<number> {
    return this.safe(() => this.client.incr(key), 0);
  }

  async expire(key: string, ttlSec: number): Promise<void> {
    await this.safe(() => this.client.expire(key, ttlSec).then(() => undefined), undefined);
  }

  async incrWithTtl(key: string, ttlSec: number): Promise<number> {
    return this.safe(async () => {
      const count = await this.client.incr(key);
      if (count === 1) await this.client.expire(key, ttlSec);
      return count;
    }, 0);
  }

  async exists(key: string): Promise<boolean> {
    return this.safe(async () => (await this.client.exists(key)) === 1, false);
  }

  async ttl(key: string): Promise<number> {
    return this.safe(() => this.client.ttl(key), -2);
  }

  async setNx(key: string, value: string, ttlSec: number): Promise<boolean> {
    return this.safe(async () => {
      const r = await this.client.set(key, value, 'EX', ttlSec, 'NX');
      return r === 'OK';
    }, false);
  }

  async withLock<T>(key: string, ttlSec: number, fn: () => Promise<T>): Promise<T> {
    const ok = await this.client.set(`lock:${key}`, '1', 'EX', ttlSec, 'NX');
    if (!ok) throw new Error(`Lock busy: ${key}`);
    try {
      return await fn();
    } finally {
      await this.client.del(`lock:${key}`);
    }
  }

  async onModuleDestroy() {
    await this.client.quit();
  }
}
