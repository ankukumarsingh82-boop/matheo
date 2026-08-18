import type { ThrottlerStorage } from '@nestjs/throttler';
import { RedisService } from '../../infrastructure/redis/redis.service';

type ThrottlerStorageRecord = {
  totalHits: number;
  timeToExpire: number;
  isBlocked: boolean;
  timeToBlockExpire: number;
};

/**
 * Shared rate-limit counters across Container App replicas.
 * Redis failures fail open (return hits=0) so a Redis blip cannot 429 a class login rush.
 */
export class RedisThrottlerStorage implements ThrottlerStorage {

  constructor(private readonly redis: RedisService) {}

  async increment(
    key: string,
    ttl: number,
    limit: number,
    blockDuration: number,
    throttlerName: string,
  ): Promise<ThrottlerStorageRecord> {
    const hitsKey = `throttle:${throttlerName}:${key}`;
    const blockKey = `throttle:${throttlerName}:block:${key}`;
    const ttlSec = Math.max(1, Math.ceil(ttl / 1000));
    const blockSec = Math.max(0, Math.ceil(blockDuration / 1000));

    if (blockSec > 0 && (await this.redis.exists(blockKey))) {
      const remaining = await this.redis.ttl(blockKey);
      const ms = Math.max(ttl, (remaining > 0 ? remaining : blockSec) * 1000);
      return {
        totalHits: limit + 1,
        timeToExpire: ms,
        isBlocked: true,
        timeToBlockExpire: ms,
      };
    }

    const totalHits = await this.redis.incrWithTtl(hitsKey, ttlSec);
    const remaining = await this.redis.ttl(hitsKey);
    const timeToExpire = remaining > 0 ? remaining * 1000 : ttl;
    const isBlocked = totalHits > limit;

    if (isBlocked && blockSec > 0) {
      await this.redis.set(blockKey, '1', blockSec);
      return {
        totalHits,
        timeToExpire,
        isBlocked: true,
        timeToBlockExpire: blockSec * 1000,
      };
    }

    return {
      totalHits,
      timeToExpire,
      isBlocked,
      timeToBlockExpire: 0,
    };
  }
}
