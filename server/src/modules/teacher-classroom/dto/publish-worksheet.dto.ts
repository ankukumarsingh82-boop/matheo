import { Type } from 'class-transformer';
import { IsArray, IsBoolean, IsDateString, IsNumber, IsOptional, IsString, IsUUID, Min, ValidateNested } from 'class-validator';

export class WorksheetQuestionMarkDto {
  @IsUUID()
  worksheetQuestionId!: string;

  @IsNumber()
  @Min(0)
  maxMarks!: number;
}

export class PublishWorksheetDto {
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => WorksheetQuestionMarkDto)
  marks!: WorksheetQuestionMarkDto[];

  @IsOptional()
  @IsBoolean()
  autoReleaseGrades?: boolean;

  @IsOptional()
  @IsDateString()
  dueAt?: string;

  @IsOptional()
  @IsString()
  note?: string;
}

export class ReleaseGradingBulkDto {
  @IsArray()
  @IsString({ each: true })
  submissionIds!: string[];
}
