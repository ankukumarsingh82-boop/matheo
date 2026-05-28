import { Injectable, OnModuleDestroy, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';

@Injectable()
export class RedisService implements OnModuleDestroy {
  private readonly logger = new Logger(RedisService.name);
  private readonly client: Redis;

  constructor(config: ConfigService) {
    if (process.env.REDIS_MOCK === 'true') {
      const RedisMock = require('ioredis-mock');
      const MockCtor = (RedisMock.default ?? RedisMock) as new () => Redis;
      this.client = new MockCtor();
      this.logger.log('Redis mock enabled');
    } else {
      this.client = new Redis({
        host: config.get<string>('redis.host'),
        port: config.get<number>('redis.port'),
        password: config.get<string>('redis.password') || undefined,
        tls: config.get<boolean>('redis.tls') ? {} : undefined,
        lazyConnect: false,
      });
    }
    this.client.on('connect', () => this.logger.log('Redis connected'));
    this.client.on('error', (e) => this.logger.error(e));
  }

  async get(key: string): Promise<string | null> {
    return this.client.get(key);
  }

  async set(key: string, value: string, ttlSec?: number): Promise<void> {
    if (ttlSec) await this.client.set(key, value, 'EX', ttlSec);
    else await this.client.set(key, value);
  }

  async del(key: string): Promise<void> {
    await this.client.del(key);
  }

  async incr(key: string): Promise<number> {
    return this.client.incr(key);
  }

  async expire(key: string, ttlSec: number): Promise<void> {
    await this.client.expire(key, ttlSec);
  }

  async incrWithTtl(key: string, ttlSec: number): Promise<number> {
    const count = await this.client.incr(key);
    if (count === 1) await this.client.expire(key, ttlSec);
    return count;
  }

  async exists(key: string): Promise<boolean> {
    return (await this.client.exists(key)) === 1;
  }

  async setNx(key: string, value: string, ttlSec: number): Promise<boolean> {
    const r = await this.client.set(key, value, 'EX', ttlSec, 'NX');
    return r === 'OK';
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
