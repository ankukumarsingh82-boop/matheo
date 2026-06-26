import {
  IsArray,
  IsEnum,
  IsInt,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { GradeLevel, WorksheetDraftStatus, WorksheetQuestionKind, WorksheetSourceKind } from '@prisma/client';

export class WorksheetQuestionInputDto {
  @IsInt()
  @Min(0)
  position!: number;

  @IsOptional()
  @IsEnum(WorksheetQuestionKind)
  kind?: WorksheetQuestionKind;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  questionRef?: string;

  @IsString()
  prompt!: string;

  @IsOptional()
  @IsString()
  answer?: string;

  @IsOptional()
  @IsNumber()
  marks?: number;

  @IsOptional()
  @IsObject()
  options?: Record<string, unknown>;

  @IsOptional()
  @IsObject()
  solution?: Record<string, unknown>;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  sourceLabel?: string;

  @IsOptional()
  @IsObject()
  metadata?: Record<string, unknown>;
}

export class CreateWorksheetDto {
  @IsString()
  @MaxLength(180)
  title!: string;

  @IsEnum(WorksheetSourceKind)
  sourceKind!: WorksheetSourceKind;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  subject?: string;

  @IsOptional()
  @IsEnum(GradeLevel)
  gradeLevel?: GradeLevel;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  bookLabel?: string;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  chapterLabel?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  exerciseLabel?: string;

  @IsOptional()
  @IsString()
  instructions?: string;

  @IsOptional()
  @IsEnum(WorksheetDraftStatus)
  status?: WorksheetDraftStatus;

  @IsOptional()
  @IsObject()
  metadata?: Record<string, unknown>;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => WorksheetQuestionInputDto)
  questions?: WorksheetQuestionInputDto[];
}

export class UpdateWorksheetDto {
  @IsOptional()
  @IsString()
  @MaxLength(180)
  title?: string;

  @IsOptional()
  @IsEnum(WorksheetSourceKind)
  sourceKind?: WorksheetSourceKind;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  subject?: string;

  @IsOptional()
  @IsEnum(GradeLevel)
  gradeLevel?: GradeLevel | null;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  bookLabel?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  chapterLabel?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  exerciseLabel?: string | null;

  @IsOptional()
  @IsString()
  instructions?: string | null;

  @IsOptional()
  @IsEnum(WorksheetDraftStatus)
  status?: WorksheetDraftStatus;

  @IsOptional()
  @IsObject()
  metadata?: Record<string, unknown> | null;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => WorksheetQuestionInputDto)
  questions?: WorksheetQuestionInputDto[];
}

export class GenerateWorksheetDto {
  @IsOptional()
  @IsString()
  @MaxLength(180)
  title?: string;

  @IsOptional()
  @IsEnum(WorksheetSourceKind)
  sourceKind?: WorksheetSourceKind;

  @IsOptional()
  @IsEnum(GradeLevel)
  gradeLevel?: GradeLevel;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  subject?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  bookLabel?: string;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  chapterLabel?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  exerciseLabel?: string;

  @IsOptional()
  @IsString()
  questionRefs?: string;

  @IsOptional()
  @IsString()
  pastedText?: string;

  @IsOptional()
  @IsString()
  instructions?: string;
}
