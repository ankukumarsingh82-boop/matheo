import { Module } from '@nestjs/common';
import { KbDbProvider } from './kb-db.provider';
import { KbQuickCanonicalRepository } from './kb-quick-canonical.repository';
import { KbQuestionRepository } from './kb-question.repository';

@Module({
  providers: [KbDbProvider, KbQuestionRepository, KbQuickCanonicalRepository],
  exports: [KbDbProvider, KbQuestionRepository, KbQuickCanonicalRepository],
})
export class KbModule {}
