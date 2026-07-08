import { ConfigService } from '@nestjs/config';
import Redis, { Cluster } from 'ioredis';

/**
 * Builds an ioredis client from the `redis` config namespace.
 *
 * Azure Managed Redis (Enterprise tier) with the OSSCluster policy exposes a
 * clustered database (port 10000): plain clients get MOVED/CROSSSLOT errors,
 * so we must use a cluster-aware client there. Standalone Redis (local dev,
 * classic Azure Cache) keeps using a plain client.
 *
 * Pass `forBullmq: true` for BullMQ connections, which require
 * `maxRetriesPerRequest: null` on their blocking clients.
 */
export function createRedisClient(
  config: ConfigService,
  { forBullmq = false }: { forBullmq?: boolean } = {},
): Redis | Cluster {
  const host = config.get<string>('redis.host') ?? 'localhost';
  const port = config.get<number>('redis.port') ?? 6379;
  const password = config.get<string>('redis.password') || undefined;
  const tls = config.get<boolean>('redis.tls') ? {} : undefined;
  const maxRetriesPerRequest = forBullmq ? null : 3;
  const connectTimeout = 10_000;
  const commandTimeout = 3_000;

  if (config.get<boolean>('redis.cluster')) {
    return new Cluster([{ host, port }], {
      // Azure's cluster nodes sit behind one hostname; skip DNS re-resolution
      // so TLS SNI keeps matching the cache hostname.
      dnsLookup: (address, callback) => callback(null, address),
      redisOptions: { password, tls, maxRetriesPerRequest, connectTimeout, commandTimeout },
      slotsRefreshTimeout: 10_000,
    });
  }

  return new Redis({
    host,
    port,
    password,
    tls,
    maxRetriesPerRequest,
    connectTimeout,
    commandTimeout,
    lazyConnect: false,
  });
}
