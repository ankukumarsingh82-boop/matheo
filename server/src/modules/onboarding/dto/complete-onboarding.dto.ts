import { IsDateString, IsIn, IsOptional, IsString } from 'class-validator';
import { GRADE_LEVELS, GradeLevel } from '../../../common/enums/unit.enum';
import { USER_ROLES, RegisterRole } from '../../auth/dto/register.dto';

export class CompleteOnboardingDto {
  @IsString()
  name!: string;

  @IsString()
  @IsIn(USER_ROLES as unknown as string[])
  role!: RegisterRole;

  @IsOptional()
  @IsString()
  @IsIn(GRADE_LEVELS as unknown as string[])
  gradeLevel?: GradeLevel;

  @IsOptional()
  @IsDateString()
  examDate?: string;

  @IsOptional()
  @IsString()
  language?: string;
}
