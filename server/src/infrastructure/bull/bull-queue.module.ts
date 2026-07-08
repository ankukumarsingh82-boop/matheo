import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { ConfigModule, ConfigService } from '@nestjs/config';

@Module({
  imports: [
    BullModule.forRootAsync({
      imports: [ConfigModule],
      useFactory: (config: ConfigService) => ({
        // Hash-tagged prefix keeps all BullMQ keys in one slot on clustered
        // Redis (Azure Cache), avoiding CROSSSLOT errors on queue scripts.
        prefix: '{bull}',
        connection: {
          host: config.get<string>('redis.host'),
          port: config.get<number>('redis.port'),
          password: config.get<string>('redis.password') || undefined,
          // Azure Cache for Redis requires TLS (rediss:// on 6380).
          tls: config.get<boolean>('redis.tls') ? {} : undefined,
          maxRetriesPerRequest: null,
        },
      }),
      inject: [ConfigService],
    }),
  ],
  exports: [BullModule],
})
export class BullQueueModule {}
