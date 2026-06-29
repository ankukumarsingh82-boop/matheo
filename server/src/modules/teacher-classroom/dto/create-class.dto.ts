import { IsEnum, IsNumber, IsOptional, IsString, Max, Min, MaxLength } from 'class-validator';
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
  @MaxLength(160)
  currentChapter?: string;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  currentTopic?: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100)
  syllabusProgress?: number;

  @IsOptional()
  @IsString()
  description?: string;
}
