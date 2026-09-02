import { IsEmail, IsString } from 'class-validator';

export class AssignClassDto {
  @IsString()
  teacherId!: string;
}

/** Query `keepClasses`: default true. `false` / `0` / `no` means the teacher takes the classes. */
export function parseKeepClassesQuery(raw?: string): boolean {
  if (raw == null || raw.trim() === '') return true;
  return !['false', '0', 'no'].includes(raw.trim().toLowerCase());
}

export class AddPrincipalStudentDto {
  @IsString()
  classId!: string;

  @IsEmail()
  email!: string;
}
