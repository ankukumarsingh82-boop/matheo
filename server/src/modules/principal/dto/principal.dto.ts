import { IsEmail, IsString } from 'class-validator';

export class AssignClassDto {
  @IsString()
  teacherId!: string;
}

export class AddPrincipalStudentDto {
  @IsString()
  classId!: string;

  @IsEmail()
  email!: string;
}
