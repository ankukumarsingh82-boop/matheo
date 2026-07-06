import { Module } from '@nestjs/common';
import { KbDbProvider } from './kb-db.provider';
import { KbQuestionRepository } from './kb-question.repository';

@Module({
  providers: [KbDbProvider, KbQuestionRepository],
  exports: [KbDbProvider, KbQuestionRepository],
})
export class KbModule {}
