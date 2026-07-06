import { Controller, Get, Param, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { EvidenceService } from './evidence.service';

@UseGuards(JwtAuthGuard)
@Controller('students')
export class EvidenceController {
  constructor(private readonly evidence: EvidenceService) {}

  @Get(':userId/concepts/:conceptCode/evidence')
  getConceptEvidence(
    @CurrentUser('id') requesterId: string,
    @Param('userId') userId: string,
    @Param('conceptCode') conceptCode: string,
  ) {
    const targetId = userId === 'me' ? requesterId : userId;
    return this.evidence.listForConcept(targetId, conceptCode);
  }
}
