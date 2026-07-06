import { IsObject, IsOptional, IsString, MaxLength } from 'class-validator';

export class RecordLearningEventDto {
  @IsString()
  @MaxLength(80)
  eventType!: string;

  @IsOptional()
  @IsObject()
  payload?: Record<string, unknown>;
}
