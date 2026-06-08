import { ErrorCode } from '@prisma/client';
import { IsArray, IsEnum, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';
import { ErrorType } from '../../../common/enums/error-type.enum';

export class CreateWrongNoteDto {
  @IsUUID() problemId!: string;
  @IsEnum(ErrorType) errorType!: ErrorType;
  @IsOptional() @IsArray() @IsEnum(ErrorCode, { each: true }) errorCodes?: ErrorCode[];
  @IsOptional() @IsString() insight?: string;
  @IsOptional() @IsString() @MaxLength(1000) studentAnswer?: string;
}
