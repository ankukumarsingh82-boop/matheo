import { IsArray, IsObject, IsOptional, IsString } from 'class-validator';

export class UpdateOnboardingSessionDto {
  @IsOptional()
  @IsString()
  entryPoint?: string;

  @IsOptional()
  @IsString()
  currentStep?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  screensViewed?: string[];

  @IsOptional()
  @IsObject()
  draft?: Record<string, unknown>;
}
