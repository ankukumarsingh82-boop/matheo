import { IsOptional, IsString, MaxLength } from 'class-validator';

export class WorksheetAiEditDto {
  @IsOptional()
  @IsString()
  @MaxLength(500)
  instruction?: string;
}
