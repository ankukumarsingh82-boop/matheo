import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { ConfigModule, ConfigService } from '@nestjs/config';
import type { StringValue } from 'ms';
import { StorageModule } from '../../infrastructure/storage/storage.module';
import { AdminGuard } from '../../common/guards/admin.guard';
import { AdminAuditInterceptor } from '../admin/admin-audit.interceptor';
import { WorksheetPdfService } from '../teacher-classroom/worksheet-pdf.service';
import { AdminReviewController } from './admin-review.controller';
import { AdminReviewService } from './admin-review.service';

@Module({
  imports: [
    StorageModule,
    JwtModule.registerAsync({
      imports: [ConfigModule],
      useFactory: (config: ConfigService) => ({
        secret: config.getOrThrow<string>('jwt.accessSecret'),
        signOptions: { expiresIn: config.getOrThrow<string>('jwt.accessTtl') as StringValue },
      }),
      inject: [ConfigService],
    }),
  ],
  controllers: [AdminReviewController],
  providers: [
    AdminReviewService,
    WorksheetPdfService,
    AdminGuard,
    AdminAuditInterceptor,
  ],
})
export class AdminReviewModule {}
