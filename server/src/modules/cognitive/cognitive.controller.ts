import { Controller, Get, Param, UseGuards } from '@nestjs/common';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { CognitiveProfileService } from './cognitive-profile.service';

@UseGuards(JwtAuthGuard)
@Controller('cognitive')
export class CognitiveController {
  constructor(private readonly profile: CognitiveProfileService) {}

  /** Rich ontology-backed student cognitive profile for the authenticated user. */
  @Get('profile')
  getMyProfile(@CurrentUser('id') userId: string) {
    return this.profile.getStudentCognitiveProfile(userId);
  }

  /** Teacher/ops: read another student's ontology cognitive profile. */
  @Get('students/:userId/profile')
  getStudentProfile(
    @CurrentUser('id') requesterId: string,
    @Param('userId') userId: string,
  ) {
    const targetId = userId === 'me' ? requesterId : userId;
    return this.profile.getStudentCognitiveProfile(targetId);
  }

  @Get('reviews/pending')
  listPendingReviews() {
    return this.profile.listPendingReviews();
  }
}
