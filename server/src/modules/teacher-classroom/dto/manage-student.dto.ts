import { IsOptional, IsString } from 'class-validator';

export class AddStudentDto {
  @IsOptional()
  @IsString()
  studentId?: string;

  @IsOptional()
  @IsString()
  email?: string;
}

export class UpdateJoinCodeDto {
  enabled!: boolean;
  expiresAt?: string | null;
}
