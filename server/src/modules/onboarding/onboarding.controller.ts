import { Body, Controller, Get, Patch, Post, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { CompleteOnboardingDto } from './dto/complete-onboarding.dto';
import { UpdateOnboardingSessionDto } from './dto/update-onboarding-session.dto';
import { OnboardingService } from './onboarding.service';

@UseGuards(JwtAuthGuard)
@Controller('onboarding')
export class OnboardingController {
  constructor(private readonly onboarding: OnboardingService) {}

  @Get('session')
  getSession(@CurrentUser('id') userId: string) {
    return this.onboarding.getSession(userId);
  }

  @Patch('session')
  updateSession(@CurrentUser('id') userId: string, @Body() dto: UpdateOnboardingSessionDto) {
    return this.onboarding.updateSession(userId, dto);
  }

  @Post('complete')
  complete(@CurrentUser('id') userId: string, @Body() dto: CompleteOnboardingDto) {
    return this.onboarding.complete(userId, dto);
  }
}
