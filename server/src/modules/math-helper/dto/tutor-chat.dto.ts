import { IsObject, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';

export class TutorChatDto {
  @IsString()
  @MinLength(1)
  @MaxLength(2000)
  message!: string;

  @IsString()
  @MinLength(3)
  @MaxLength(4000)
  question!: string;

  @IsObject()
  solveResult!: Record<string, unknown>;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  sessionId?: string;
}
