import { IsEmail, IsString, Matches, MinLength } from 'class-validator';

export class AuthIdentifierDto {
  @IsEmail()
  email!: string;
}

export class AuthIdentifierOtpDto extends AuthIdentifierDto {
  @IsString()
  @Matches(/^\d{6}$/)
  code!: string;
}

export class FinishSignupDto {
  @IsString()
  ticket!: string;

  @IsString()
  @MinLength(1)
  name!: string;

  @IsString()
  @MinLength(8)
  password!: string;
}

export class ResetPasswordOtpDto extends AuthIdentifierOtpDto {
  @IsString()
  @MinLength(8)
  password!: string;
}
