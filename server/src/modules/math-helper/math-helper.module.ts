import { Module } from '@nestjs/common';
import { MathOcrModule } from '../../infrastructure/math-ocr/math-ocr.module';
import { AttemptsModule } from '../attempts/attempts.module';
import { MemoryModule } from '../memory/memory.module';
import { ConceptResolverService } from '../../common/curriculum/concept-resolver.service';
import { MathHelperController } from './math-helper.controller';
import { MathHelperService } from './math-helper.service';

@Module({
  imports: [AttemptsModule, MathOcrModule, MemoryModule],
  controllers: [MathHelperController],
  providers: [MathHelperService, ConceptResolverService],
  exports: [MathHelperService, ConceptResolverService],
})
export class MathHelperModule {}
