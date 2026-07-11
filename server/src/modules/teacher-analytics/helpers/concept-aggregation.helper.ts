import type { ConceptRow } from '../teacher-analytics.types';

type MasteryRow = {
  userId: string;
  conceptId: string;
  masteryScore: number;
  trend: string;
  evidenceCount: number;
  concept: { id: string; code: string; name: string };
};

export function groupConceptsByBand(mastery: MasteryRow[]): {
  needsWork: ConceptRow[];
  developing: ConceptRow[];
  strong: ConceptRow[];
} {
  const toRow = (row: MasteryRow): ConceptRow => ({
    conceptId: row.conceptId,
    code: row.concept.code,
    name: row.concept.name,
    masteryScore: row.masteryScore,
    trend: row.trend,
    evidenceCount: row.evidenceCount,
  });

  return {
    needsWork: mastery.filter((r) => r.masteryScore < 60).map(toRow),
    developing: mastery.filter((r) => r.masteryScore >= 60 && r.masteryScore < 80).map(toRow),
    strong: mastery.filter((r) => r.masteryScore >= 80).map(toRow),
  };
}

export function aggregateClassWeakConcepts(
  masteryByStudent: MasteryRow[],
  studentCount: number,
  limit = 5,
): Array<{
  conceptId: string;
  code: string;
  name: string;
  averageMasteryPct: number;
  studentsBelowThreshold: number;
}> {
  const byConcept = new Map<
    string,
    { code: string; name: string; scores: number[]; belowThreshold: number }
  >();

  for (const row of masteryByStudent) {
    const existing = byConcept.get(row.conceptId) ?? {
      code: row.concept.code,
      name: row.concept.name,
      scores: [],
      belowThreshold: 0,
    };
    existing.scores.push(row.masteryScore);
    if (row.masteryScore < 60) existing.belowThreshold += 1;
    byConcept.set(row.conceptId, existing);
  }

  return [...byConcept.entries()]
    .map(([conceptId, data]) => ({
      conceptId,
      code: data.code,
      name: data.name,
      averageMasteryPct: data.scores.reduce((a, b) => a + b, 0) / data.scores.length,
      studentsBelowThreshold: data.belowThreshold,
    }))
    .filter((row) => studentCount > 0 && row.studentsBelowThreshold > 0)
    .sort((a, b) => a.averageMasteryPct - b.averageMasteryPct)
    .slice(0, limit);
}

export function overallMasteryPct(mastery: MasteryRow[]): number | null {
  if (!mastery.length) return null;
  return mastery.reduce((sum, row) => sum + row.masteryScore, 0) / mastery.length;
}

export function countConceptsAtRisk(mastery: MasteryRow[]): number {
  return mastery.filter((row) => row.masteryScore < 60).length;
}

export function countVeryWeakConcepts(mastery: MasteryRow[]): number {
  return mastery.filter((row) => row.masteryScore < 35).length;
}
