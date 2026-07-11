import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Redis, { Cluster, type ClusterOptions } from 'ioredis';

const logger = new Logger('RedisClient');

/** Per-signature throttle so MOVED / reconnect storms cannot fill Log Analytics. */
const ERROR_LOG_INTERVAL_MS = 30_000;
const lastErrorLogAt = new Map<string, number>();

function errorSignature(err: Error): string {
  const msg = err.message || String(err);
  if (msg.includes('MOVED')) return 'MOVED';
  if (msg.includes('slots cache')) return 'slots-cache';
  if (msg.includes('ECONNREFUSED')) return 'ECONNREFUSED';
  if (msg.includes('ETIMEDOUT') || msg.includes('timed out')) return 'timeout';
  if (msg.includes('CLUSTERDOWN')) return 'CLUSTERDOWN';
  // Cap length so the map stays bounded for novel messages.
  return msg.slice(0, 80);
}

function attachThrottledErrorHandler(client: Redis | Cluster): void {
  client.on('error', (err: Error) => {
    const key = errorSignature(err);
    const now = Date.now();
    const last = lastErrorLogAt.get(key) ?? 0;
    if (now - last < ERROR_LOG_INTERVAL_MS) return;
    lastErrorLogAt.set(key, now);
    // Message only — no stack for known cluster/redirect noise (Jul 8 cost spike).
    logger.error(`Redis client error [${key}]: ${err.message}`);
  });
}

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

  let client: Redis | Cluster;

  if (config.get<boolean>('redis.cluster')) {
    const natMap: ClusterOptions['natMap'] = {};
    // After dnsLookup rewrites node IPs to the public hostname, remap the
    // internal cluster ports Azure advertises (85xx) back to the public port.
    for (let nodePort = 8_500; nodePort <= 8_599; nodePort += 1) {
      natMap[`${host}:${nodePort}`] = { host, port };
    }

    client = new Cluster([{ host, port }], {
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
  } else {
    client = new Redis({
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

  attachThrottledErrorHandler(client);
  return client;
}

/**
 * Soft check: Managed Redis / REDIS_CLUSTER expects cluster mode.
 * Logs once and continues — never exits (avoids outage on env typos).
 */
export function warnIfClusterModeMissing(config: ConfigService): void {
  if (process.env.REDIS_MOCK === 'true') return;

  const cluster = config.get<boolean>('redis.cluster') === true;
  if (cluster) return;

  const port = config.get<number>('redis.port') ?? 6379;
  const envWantsCluster = process.env.REDIS_CLUSTER === 'true';
  const looksLikeManaged = envWantsCluster || port === 10000;

  if (!looksLikeManaged) return;

  logger.error(
    'Redis cluster mode is OFF but Azure Managed Redis / REDIS_CLUSTER suggests it should be ON. ' +
      'Standalone clients get MOVED errors and can flood Log Analytics. ' +
      'Set REDIS_CLUSTER=true or use port 10000 in REDIS_URL. Continuing without exiting.',
  );
}
