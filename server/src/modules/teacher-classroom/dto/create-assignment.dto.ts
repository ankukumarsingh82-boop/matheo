import { IsEnum, IsNumber, IsOptional, IsString, MaxLength } from 'class-validator';
import { AssignmentKind, AssignmentStatus } from '@prisma/client';

export class CreateAssignmentDto {
  @IsString()
  @MaxLength(180)
  title!: string;

  @IsString()
  instructions!: string;

  @IsOptional()
  @IsEnum(AssignmentKind)
  kind?: AssignmentKind;

  @IsOptional()
  @IsEnum(AssignmentStatus)
  status?: AssignmentStatus;

  @IsOptional()
  @IsString()
  fileUrl?: string;

  @IsOptional()
  @IsString()
  fileName?: string;

  @IsOptional()
  @IsString()
  mimeType?: string;

  @IsOptional()
  @IsNumber()
  totalMarks?: number;

  @IsOptional()
  @IsString()
  dueAt?: string | null;
}
