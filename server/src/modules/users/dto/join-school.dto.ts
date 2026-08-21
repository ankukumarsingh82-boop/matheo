import { IsString, MinLength } from 'class-validator';

export class JoinSchoolDto {
  @IsString()
  @MinLength(4)
  code!: string;
}
