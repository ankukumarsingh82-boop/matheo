import { Injectable, Logger } from '@nestjs/common';
import type { CorrectorGradingSetup } from './grading-setup.mapper';

/**
 * Marking plans are no longer generated at publish time.
 * Grading uses work-first evidence-ledger marking in the corrector at submit time.
 * This service remains as a thin compatibility shim for older assignments.
 */
@Injectable()
export class AssignmentMarkingPlanService {
  private readonly logger = new Logger(AssignmentMarkingPlanService.name);

  async ensureReadyForGrading(
    _assignmentId: string,
    setup: CorrectorGradingSetup,
  ): Promise<CorrectorGradingSetup> {
    return setup;
  }

  enqueue(_assignmentId: string): void {
    this.logger.debug('Marking plan enqueue skipped — publish-time plans are disabled');
  }
}
