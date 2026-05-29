import { IsEnum, IsOptional, IsUUID } from 'class-validator';
import type { PersonalizationLang } from '../student-personalization.types';

export class StudentPersonalizationQueryDto {
  @IsUUID()
  userId!: string;

  @IsOptional()
  @IsUUID()
  sessionId?: string;

  @IsOptional()
  @IsUUID()
  problemId?: string;

  @IsOptional()
  @IsEnum(['en', 'hi', 'ko'])
  lang?: PersonalizationLang;
}
