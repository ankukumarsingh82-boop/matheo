import { IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';

const difficultyTags = ['easy', 'medium', 'difficult'] as const;
const questionTypes = ['MCQ', 'FREE_RESPONSE'] as const;

export class ChapterTestDto {
  @IsOptional()
  @IsInt()
  @Min(7)
  @Max(12)
  classLevel?: number;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  chapterCode?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  chapter?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(40)
  questionCount?: number;

  @IsOptional()
  @IsIn(difficultyTags)
  difficulty?: 'easy' | 'medium' | 'difficult';

  @IsOptional()
  @IsIn(questionTypes)
  questionType?: 'MCQ' | 'FREE_RESPONSE';
}

export class WeeklyAssessmentDto {
  @IsOptional()
  @IsInt()
  @Min(7)
  @Max(12)
  classLevel?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(40)
  questionCount?: number;

  @IsOptional()
  @IsIn(difficultyTags)
  difficulty?: 'easy' | 'medium' | 'difficult';

  @IsOptional()
  @IsIn(questionTypes)
  questionType?: 'MCQ' | 'FREE_RESPONSE';
}
