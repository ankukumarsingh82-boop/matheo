import { Module } from '@nestjs/common';
import { MathOcrService } from './math-ocr.service';

@Module({
  providers: [MathOcrService],
  exports: [MathOcrService],
})
export class MathOcrModule {}
