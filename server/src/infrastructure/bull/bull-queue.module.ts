import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { ConfigModule, ConfigService } from '@nestjs/config';
import type { ConnectionOptions } from 'bullmq';
import { createRedisClient } from '../redis/redis-client.factory';

@Module({
  imports: [
    BullModule.forRootAsync({
      imports: [ConfigModule],
      useFactory: (config: ConfigService) => ({
        // Hash-tagged prefix keeps all BullMQ keys in one slot on clustered
        // Redis (Azure Managed Redis), avoiding CROSSSLOT errors.
        prefix: '{bull}',
        // Cast needed: bullmq bundles its own ioredis copy whose types differ
        // slightly from the app-level ioredis; the runtime API is compatible.
        connection: createRedisClient(config, { forBullmq: true }) as unknown as ConnectionOptions,
      }),
      inject: [ConfigService],
    }),
  ],
  exports: [BullModule],
})
export class BullQueueModule {}
