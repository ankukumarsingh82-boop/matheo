import { IsNumber, IsOptional, IsString } from 'class-validator';

export class GradeSubmissionDto {
  @IsOptional()
  @IsNumber()
  marksScored?: number;

  @IsOptional()
  @IsNumber()
  maxMarks?: number;

  @IsOptional()
  @IsString()
  teacherNote?: string;
}
