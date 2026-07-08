import { ConfigService } from '@nestjs/config';
import Redis, { Cluster, type ClusterOptions } from 'ioredis';

/**
 * Builds an ioredis client from the `redis` config namespace.
 *
 * Azure Managed Redis (Enterprise) with OSSCluster exposes port 10000 but
 * CLUSTER SLOTS returns internal node IPs/ports that Container Apps cannot
 * reach. We always resolve node hostnames back to the public cache hostname
 * and map discovered node ports back to the public port.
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
  const tls = config.get<boolean>('redis.tls') ? { servername: host } : undefined;
  const maxRetriesPerRequest = forBullmq ? null : 3;
  const connectTimeout = 10_000;
  const commandTimeout = 3_000;

  if (config.get<boolean>('redis.cluster')) {
    const natMap: ClusterOptions['natMap'] = {};
    // After dnsLookup rewrites node IPs to the public hostname, remap the
    // internal cluster ports Azure advertises (85xx) back to the public port.
    for (let nodePort = 8_500; nodePort <= 8_599; nodePort += 1) {
      natMap[`${host}:${nodePort}`] = { host, port };
    }

    return new Cluster([{ host, port }], {
      dnsLookup: (_address, callback) => callback(null, host),
      natMap,
      enableReadyCheck: false,
      enableOfflineQueue: true,
      slotsRefreshTimeout: 10_000,
      clusterRetryStrategy: (times) => (times > 5 ? null : Math.min(times * 300, 2_000)),
      redisOptions: {
        password,
        tls,
        maxRetriesPerRequest,
        connectTimeout,
        commandTimeout,
        lazyConnect: true,
      },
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
    lazyConnect: true,
  });
}
