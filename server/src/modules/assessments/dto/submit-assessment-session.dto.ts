import { Type } from 'class-transformer';
import {
  IsArray,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

export class DescriptiveAnswerDraftDto {
  @IsInt()
  @Min(0)
  @Max(39)
  questionIndex!: number;

  @IsOptional()
  @IsString()
  @MaxLength(8000)
  studentWork?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(3)
  hintsUsed?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  durationSec?: number;
}

export class SubmitAssessmentSessionDto {
  @IsOptional()
  @IsInt()
  @Min(0)
  durationSec?: number;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => DescriptiveAnswerDraftDto)
  descriptiveAnswers?: DescriptiveAnswerDraftDto[];
}
