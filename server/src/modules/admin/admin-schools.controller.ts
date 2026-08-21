import { Body, Controller, Get, Param, Post, UseGuards, UseInterceptors } from '@nestjs/common';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { AdminGuard } from '../../common/guards/admin.guard';
import { AdminAuditInterceptor } from './admin-audit.interceptor';
import { AdminSchoolsService } from './admin-schools.service';
import { CreatePrincipalDto, CreateSchoolDto } from './dto/admin-schools.dto';

@UseGuards(JwtAuthGuard, AdminGuard)
@UseInterceptors(AdminAuditInterceptor)
@Controller('admin/schools')
export class AdminSchoolsController {
  constructor(private readonly service: AdminSchoolsService) {}

  @Get()
  list() {
    return this.service.listSchools();
  }

  @Post()
  create(@Body() dto: CreateSchoolDto) {
    return this.service.createSchool(dto);
  }

  @Post(':tenantId/principal')
  createPrincipal(
    @Param('tenantId') tenantId: string,
    @Body() dto: CreatePrincipalDto,
  ) {
    return this.service.createPrincipal(tenantId, dto);
  }
}
