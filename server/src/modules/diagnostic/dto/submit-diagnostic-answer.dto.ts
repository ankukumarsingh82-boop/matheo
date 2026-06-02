import { IsInt, IsOptional, IsUUID, Max, Min } from 'class-validator';

export class SubmitDiagnosticAnswerDto {
  @IsUUID()
  sessionId!: string;

  @IsUUID()
  problemId!: string;

  @IsUUID()
  choiceId!: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100)
  confidence?: number;
}
