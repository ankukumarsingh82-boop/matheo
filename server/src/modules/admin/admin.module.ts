import { Module } from '@nestjs/common';
import { AdminController } from './admin.controller';
import { AdminService } from './admin.service';
import { AdminGuard } from '../../common/guards/admin.guard';
import { AdminAuditInterceptor } from './admin-audit.interceptor';
import { LegacySeedCleanupBootstrap } from './legacy-seed-cleanup.bootstrap';
import { AdminCognitiveController } from './admin-cognitive.controller';
import { AdminCognitiveService } from './admin-cognitive.service';
import { AdminSchoolsController } from './admin-schools.controller';
import { AdminSchoolsService } from './admin-schools.service';
import { MemoryModule } from '../memory/memory.module';
import { AuthModule } from '../auth/auth.module';

@Module({
  imports: [MemoryModule, AuthModule],
  controllers: [AdminController, AdminCognitiveController, AdminSchoolsController],
  providers: [
    AdminService,
    AdminCognitiveService,
    AdminSchoolsService,
    AdminGuard,
    AdminAuditInterceptor,
    LegacySeedCleanupBootstrap,
  ],
})
export class AdminModule {}
