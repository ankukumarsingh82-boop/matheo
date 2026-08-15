import { Module } from '@nestjs/common';
import { AdminController } from './admin.controller';
import { AdminService } from './admin.service';
import { AdminGuard } from '../../common/guards/admin.guard';
import { AdminAuditInterceptor } from './admin-audit.interceptor';
import { LegacySeedCleanupBootstrap } from './legacy-seed-cleanup.bootstrap';
import { AdminCognitiveController } from './admin-cognitive.controller';
import { AdminCognitiveService } from './admin-cognitive.service';
import { MemoryModule } from '../memory/memory.module';

@Module({
  imports: [MemoryModule],
  controllers: [AdminController, AdminCognitiveController],
  providers: [
    AdminService,
    AdminCognitiveService,
    AdminGuard,
    AdminAuditInterceptor,
    LegacySeedCleanupBootstrap,
  ],
})
export class AdminModule {}
