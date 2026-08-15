import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { ConsolidationJobBService } from './consolidation-job-b.service';

@Injectable()
export class ConsolidationSchedulerService {
  private readonly logger = new Logger(ConsolidationSchedulerService.name);

  constructor(private readonly jobB: ConsolidationJobBService) {}

  /** Nightly sweep for (student, chapter) cursors that crossed the threshold. */
  @Cron('15 2 * * *')
  async nightlyConsolidationSweep() {
    try {
      const ran = await this.jobB.runDueCursors(100);
      this.logger.log(`Nightly consolidation sweep finished: scanned=${ran}`);
    } catch (err) {
      this.logger.error(`Nightly consolidation sweep failed: ${(err as Error).message}`);
    }
  }
}
