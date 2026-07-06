import { IsInt, Max, Min } from 'class-validator';

export class RequestAssessmentHintDto {
  @IsInt()
  @Min(0)
  @Max(39)
  questionIndex!: number;
}
