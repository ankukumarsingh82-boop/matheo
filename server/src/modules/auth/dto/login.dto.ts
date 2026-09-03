import { IsEmail, IsString, MinLength, ValidateIf } from 'class-validator';

/** Classroom seeds: name@edubase and *@vedora.local (not RFC emails, short name passwords). */
export function isSeededAccountEmail(email?: string): boolean {
  return /^[^\s@]+@(edubase|vedora\.local)$/i.test((email ?? '').trim());
}

export class LoginDto {
  @IsString()
  @ValidateIf((_, value) => !isSeededAccountEmail(value))
  @IsEmail()
  email!: string;

  @IsString()
  @MinLength(1)
  @ValidateIf((dto: LoginDto) => !isSeededAccountEmail(dto.email))
  @MinLength(8)
  password!: string;
}
