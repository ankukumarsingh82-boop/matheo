import {
  IsArray,
  IsEnum,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { GradeLevel, LessonPlanBlockKind, LessonPlanStatus } from '@prisma/client';

export class LessonPlanBlockInputDto {
  @IsInt()
  @Min(0)
  position!: number;

  @IsEnum(LessonPlanBlockKind)
  kind!: LessonPlanBlockKind;

  @IsString()
  @MaxLength(140)
  title!: string;

  @IsString()
  body!: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  durationMin?: number;

  @IsOptional()
  @IsObject()
  metadata?: Record<string, unknown>;
}

export class CreateLessonPlanDto {
  @IsString()
  @MaxLength(180)
  title!: string;

  @IsString()
  @MaxLength(180)
  topic!: string;

  @IsOptional()
  @IsEnum(GradeLevel)
  gradeLevel?: GradeLevel;

  @IsOptional()
  @IsInt()
  @Min(1)
  durationMin?: number;

  @IsOptional()
  @IsEnum(LessonPlanStatus)
  status?: LessonPlanStatus;

  @IsOptional()
  @IsString()
  teachingGoal?: string;

  @IsOptional()
  @IsString()
  homeworkNote?: string;

  @IsOptional()
  @IsObject()
  metadata?: Record<string, unknown>;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => LessonPlanBlockInputDto)
  blocks?: LessonPlanBlockInputDto[];
}

export class UpdateLessonPlanDto {
  @IsOptional()
  @IsString()
  @MaxLength(180)
  title?: string;

  @IsOptional()
  @IsString()
  @MaxLength(180)
  topic?: string;

  @IsOptional()
  @IsEnum(GradeLevel)
  gradeLevel?: GradeLevel | null;

  @IsOptional()
  @IsInt()
  @Min(1)
  durationMin?: number;

  @IsOptional()
  @IsEnum(LessonPlanStatus)
  status?: LessonPlanStatus;

  @IsOptional()
  @IsString()
  teachingGoal?: string | null;

  @IsOptional()
  @IsString()
  homeworkNote?: string | null;

  @IsOptional()
  @IsObject()
  metadata?: Record<string, unknown> | null;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => LessonPlanBlockInputDto)
  blocks?: LessonPlanBlockInputDto[];
}

export class GenerateLessonPlanDto {
  @IsOptional()
  @IsString()
  @MaxLength(180)
  title?: string;

  @IsString()
  @MaxLength(180)
  topic!: string;

  @IsOptional()
  @IsEnum(GradeLevel)
  gradeLevel?: GradeLevel;

  @IsOptional()
  @IsInt()
  @Min(1)
  durationMin?: number;

  @IsOptional()
  @IsString()
  teachingGoal?: string;

  @IsOptional()
  @IsString()
  homeworkNote?: string;

  @IsOptional()
  @IsString()
  teacherNotes?: string;
}
