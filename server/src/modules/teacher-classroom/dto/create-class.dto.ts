import { IsEnum, IsOptional, IsString, MaxLength } from 'class-validator';
import { GradeLevel } from '@prisma/client';

export class CreateClassDto {
  @IsString()
  @MaxLength(120)
  name!: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  subject?: string;

  @IsOptional()
  @IsEnum(GradeLevel)
  gradeLevel?: GradeLevel;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  section?: string;

  @IsOptional()
  @IsString()
  description?: string;
}
