import { Module } from '@nestjs/common';
import { MathOcrModule } from '../../infrastructure/math-ocr/math-ocr.module';
import { AttemptsModule } from '../attempts/attempts.module';
import { MathHelperController } from './math-helper.controller';
import { MathHelperService } from './math-helper.service';

@Module({
  imports: [AttemptsModule, MathOcrModule],
  controllers: [MathHelperController],
  providers: [MathHelperService],
  exports: [MathHelperService],
})
export class MathHelperModule {}
