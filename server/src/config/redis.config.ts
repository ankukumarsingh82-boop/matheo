import { registerAs } from '@nestjs/config';

// In production (Azure Container Apps + Azure Managed Redis) the connection
// is wired in as a single REDIS_URL secret (`rediss://:password@host:10000`).
// Port 10000 (or REDIS_CLUSTER=true) enables the ioredis Cluster client.
// For local dev we still support REDIS_HOST / REDIS_PORT / REDIS_PASSWORD.
function fromUrl(raw: string) {
  const u = new URL(raw);
  const port = Number(u.port || (u.protocol === 'rediss:' ? 6380 : 6379));
  return {
    host: u.hostname,
    port,
    password: decodeURIComponent(u.password || ''),
    tls: u.protocol === 'rediss:',
    // Azure Managed Redis (Enterprise) exposes OSS-cluster databases on port
    // 10000; those need an ioredis Cluster client. Can be forced via env.
    cluster: process.env.REDIS_CLUSTER === 'true' || port === 10000,
  };
}

export default registerAs('redis', () => {
  const url = process.env.REDIS_URL;
  if (url) {
    try {
      return fromUrl(url);
    } catch {
      // fall through to discrete vars if URL is malformed
    }
  }
  return {
    host: process.env.REDIS_HOST ?? 'localhost',
    port: parseInt(process.env.REDIS_PORT ?? '6379', 10),
    password: process.env.REDIS_PASSWORD ?? '',
    tls: process.env.REDIS_TLS === 'true',
    cluster: process.env.REDIS_CLUSTER === 'true',
  };
});
