import {
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
  IsIn,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { Transform, Type } from 'class-transformer';
import { GradeLevel, WorksheetDraftStatus, WorksheetQuestionKind, WorksheetSourceKind } from '@prisma/client';

export class WorksheetQuestionInputDto {
  @IsOptional()
  @IsUUID()
  id?: string;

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
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  marks?: number;

  @IsOptional()
  options?: unknown;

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

export class UpdateWorksheetQuestionMarksDto {
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  marks!: number;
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

export class QuickGenerateSectionDto {
  @IsString()
  @MaxLength(120)
  id!: string;

  @IsString()
  @MaxLength(180)
  label!: string;

  @IsIn(['mcq', 'very_short', 'short', 'long', 'case_study'])
  questionType!: 'mcq' | 'very_short' | 'short' | 'long' | 'case_study';

  @IsInt()
  @Min(1)
  questionCount!: number;

  @IsNumber()
  @Min(0.5)
  marksPerQuestion!: number;
}

export class QuickChapterSelectionDto {
  @IsOptional()
  @IsString()
  canonicalChapterId?: string;

  @IsOptional()
  @IsString()
  documentId?: string;

  @IsOptional()
  @IsInt()
  chapterNumber?: number;

  @IsOptional()
  @IsString()
  @MaxLength(180)
  title?: string;
}

export class QuickGenerateWorksheetDto {
  @IsOptional()
  @IsString()
  documentId?: string;

  @IsString()
  @MaxLength(20)
  classLevel!: string;

  @IsString()
  @MaxLength(80)
  subject!: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  classSection?: string;

  @IsOptional()
  @IsArray()
  @IsInt({ each: true })
  chapterNumbers?: number[];

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => QuickChapterSelectionDto)
  chapterSelections?: QuickChapterSelectionDto[];

  @IsIn(['easy', 'medium', 'hard', 'mixed'])
  difficulty!: 'easy' | 'medium' | 'hard' | 'mixed';

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => QuickGenerateSectionDto)
  sections!: QuickGenerateSectionDto[];

  @IsOptional()
  @IsString()
  @MaxLength(180)
  title?: string;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  bookTitle?: string;

  /** Local QA only: dump every Worksheet Simple Mode question. Ignored/rejected in production. */
  @IsOptional()
  @IsBoolean()
  @Transform(({ value }) => value === true || value === 'true')
  dumpAllNewIngest?: boolean;
}

export class CustomSelectMarksByTypeDto {
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  mcq?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  very_short?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  short?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  long?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  case_study?: number;
}

export class CustomSelectWorksheetDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayUnique()
  @IsUUID('all', { each: true })
  questionIds!: string[];

  @IsOptional()
  @ValidateNested()
  @Type(() => CustomSelectMarksByTypeDto)
  marksByType?: CustomSelectMarksByTypeDto;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  classLevel?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  subject?: string;

  @IsOptional()
  @IsString()
  @MaxLength(180)
  title?: string;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => QuickChapterSelectionDto)
  chapterSelections?: QuickChapterSelectionDto[];
}
