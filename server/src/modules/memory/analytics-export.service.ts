import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';

/**
 * Phase 4 placeholder: exports aggregate snapshots for a future warehouse.
 * Keeps OLTP queries light by materializing simple JSON snapshots locally.
 */
@Injectable()
export class AnalyticsExportService {
  private readonly logger = new Logger(AnalyticsExportService.name);

  constructor(private readonly prisma: PrismaService) {}

  @Cron('30 3 * * *')
  async exportDailySnapshot() {
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const [events, masteryUpdates, evidenceRows] = await Promise.all([
      this.prisma.learningEvent.count({ where: { eventTime: { gte: since } } }),
      this.prisma.masteryEvent.count({ where: { createdAt: { gte: since } } }),
      this.prisma.conceptEvidence.count({ where: { createdAt: { gte: since } } }),
    ]);

    this.logger.log(
      `Analytics snapshot (deferred warehouse): events=${events}, masteryEvents=${masteryUpdates}, evidence=${evidenceRows}`,
    );

    return { events, masteryUpdates, evidenceRows, exportedAt: new Date().toISOString() };
  }
}
