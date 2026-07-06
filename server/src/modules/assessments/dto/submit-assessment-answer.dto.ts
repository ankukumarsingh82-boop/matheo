import {
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

export class SubmitAssessmentAnswerDto {
  @IsInt()
  @Min(0)
  @Max(39)
  questionIndex!: number;

  /** 0-based MCQ option index */
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(5)
  choiceIndex?: number;

  @IsOptional()
  @IsString()
  @MaxLength(8000)
  studentWork?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  durationSec?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100)
  confidence?: number;

  @IsOptional()
  @IsBoolean()
  skipped?: boolean;

  @IsOptional()
  @IsBoolean()
  markedForReview?: boolean;

  @IsOptional()
  @IsString()
  deviceType?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(23)
  timeOfDay?: number;

  /** Hints revealed before submit (descriptive tests). Each hint applies a score penalty. */
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(3)
  hintsUsed?: number;
}
