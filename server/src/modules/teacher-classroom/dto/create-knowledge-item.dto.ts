import { IsEnum, IsOptional, IsString, MaxLength } from 'class-validator';
import { GradeLevel, KnowledgeSourceKind } from '@prisma/client';

export class CreateKnowledgeItemDto {
  @IsOptional()
  @IsEnum(KnowledgeSourceKind)
  kind?: KnowledgeSourceKind;

  @IsString()
  @MaxLength(180)
  title!: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsEnum(GradeLevel)
  gradeLevel?: GradeLevel;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  chapter?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  topic?: string;

  @IsOptional()
  @IsString()
  textContent?: string;

  @IsOptional()
  @IsString()
  fileUrl?: string;

  @IsOptional()
  @IsString()
  fileName?: string;

  @IsOptional()
  @IsString()
  mimeType?: string;
}
