import { RedisThrottlerStorage } from './redis-throttler.storage';

describe('RedisThrottlerStorage', () => {
  it('blocks after limit hits and fail-opens when Redis returns 0', async () => {
    const store = new Map<string, { value: string; ttl: number }>();
    const redis = {
      async incrWithTtl(key: string, ttlSec: number) {
        const cur = Number(store.get(key)?.value ?? 0) + 1;
        store.set(key, { value: String(cur), ttl: ttlSec });
        return cur;
      },
      async ttl(key: string) {
        return store.get(key)?.ttl ?? -2;
      },
      async exists(key: string) {
        return store.has(key);
      },
      async set(key: string, value: string, ttlSec?: number) {
        store.set(key, { value, ttl: ttlSec ?? 0 });
      },
    };
    const storage = new RedisThrottlerStorage(redis as never);

    const first = await storage.increment('k', 60_000, 2, 60_000, 'auth');
    expect(first.isBlocked).toBe(false);
    expect(first.totalHits).toBe(1);

    const second = await storage.increment('k', 60_000, 2, 60_000, 'auth');
    expect(second.isBlocked).toBe(false);

    const third = await storage.increment('k', 60_000, 2, 60_000, 'auth');
    expect(third.isBlocked).toBe(true);
    expect(third.totalHits).toBe(3);

    const down = new RedisThrottlerStorage({
      incrWithTtl: async () => 0,
      ttl: async () => -2,
      exists: async () => false,
      set: async () => undefined,
    } as never);
    const open = await down.increment('x', 60_000, 5, 60_000, 'auth');
    expect(open.isBlocked).toBe(false);
    expect(open.totalHits).toBe(0);
  });
});
