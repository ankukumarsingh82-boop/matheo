import { IsOptional, IsString, MaxLength } from 'class-validator';

export class WorksheetAiEditDto {
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  instruction?: string;
}
