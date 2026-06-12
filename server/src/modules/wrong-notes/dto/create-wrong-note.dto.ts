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

export class CreateManualWrongNoteDto {
  @IsEnum(ErrorType) errorType!: ErrorType;
  @IsOptional() @IsString() @MaxLength(4000) question?: string;
  @IsOptional() @IsString() @MaxLength(2000) answer?: string;
  @IsOptional() @IsString() @MaxLength(1000) studentAnswer?: string;
  @IsOptional() @IsString() @MaxLength(1000) insight?: string;
}
