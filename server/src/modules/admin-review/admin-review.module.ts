import { Module } from '@nestjs/common';
import { StorageModule } from '../../infrastructure/storage/storage.module';
import { AdminGuard } from '../../common/guards/admin.guard';
import { AdminAuditInterceptor } from '../admin/admin-audit.interceptor';
import { WorksheetPdfService } from '../teacher-classroom/worksheet-pdf.service';
import { AdminReviewController } from './admin-review.controller';
import { AdminReviewService } from './admin-review.service';

@Module({
  imports: [StorageModule],
  controllers: [AdminReviewController],
  providers: [
    AdminReviewService,
    WorksheetPdfService,
    AdminGuard,
    AdminAuditInterceptor,
  ],
})
export class AdminReviewModule {}
