/**
 * Loaders for Vedora curriculum ontology JSON.
 * Chapter files reference global codes; resolve labels from the registry.
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type {
  ChapterOntology,
  GlobalRegistry,
  GlobalMisconception,
  GlobalStrength,
  GlobalConcept,
  GlobalSkill,
  GlobalIndicator,
  OntologyIdMap,
} from './ontology.types';
import { ONTOLOGY_SCHEMA_VERSION } from './ontology.types';

const ONTOLOGY_ROOT = __dirname;

function readJson<T>(relativePath: string): T {
  const full = join(ONTOLOGY_ROOT, relativePath);
  return JSON.parse(readFileSync(full, 'utf8')) as T;
}

export type OntologyManifest = {
  schemaVersion: string;
  classes: Record<
    string,
    {
      grade: number;
      chapters: Array<{
        chapterCode: string;
        titleEn: string;
        path: string;
        status: string;
      }>;
    }
  >;
};

export function loadOntologyManifest(): OntologyManifest {
  return readJson<OntologyManifest>('manifest.json');
}

export function loadGlobalRegistry(): GlobalRegistry {
  const registry = readJson<GlobalRegistry>('global-registry.json');
  if (registry.schemaVersion !== ONTOLOGY_SCHEMA_VERSION) {
    throw new Error(
      `Ontology schema mismatch: expected ${ONTOLOGY_SCHEMA_VERSION}, got ${registry.schemaVersion}`,
    );
  }
  return registry;
}

/** Stable public IDs for APIs/seeds (C0001, S0001, M0001, LO0001, …). */
export function loadOntologyIdMap(): OntologyIdMap {
  return readJson<OntologyIdMap>(join('consolidation', 'id-map.json'));
}

export function publicIdFor(
  idMap: OntologyIdMap,
  kind: keyof Pick<
    OntologyIdMap,
    | 'concepts'
    | 'learningOutcomes'
    | 'skills'
    | 'misconceptions'
    | 'strengths'
    | 'indicators'
  >,
  semanticCode: string,
): string | undefined {
  return idMap[kind][semanticCode];
}

export function loadChapterOntology(
  ncertClass: string,
  chapterCode: string,
): ChapterOntology {
  const chapter = readJson<ChapterOntology>(
    join('chapters', ncertClass, `${chapterCode}.json`),
  );
  if (chapter.schemaVersion !== ONTOLOGY_SCHEMA_VERSION) {
    throw new Error(
      `Chapter schema mismatch for ${chapterCode}: expected ${ONTOLOGY_SCHEMA_VERSION}, got ${chapter.schemaVersion}`,
    );
  }
  return chapter;
}

export function indexRegistry(registry: GlobalRegistry) {
  const byCode = <T extends { code: string }>(rows: T[]) =>
    new Map(rows.map((row) => [row.code, row]));

  return {
    misconceptions: byCode<GlobalMisconception>(registry.misconceptions),
    strengths: byCode<GlobalStrength>(registry.strengths),
    concepts: byCode<GlobalConcept>(registry.concepts),
    skills: byCode<GlobalSkill>(registry.skills),
    indicators: byCode<GlobalIndicator>(registry.indicators),
  };
}

/** Closed misconception code set for a chapter (for LLM classify-only prompts). */
export function chapterMisconceptionCodes(chapter: ChapterOntology): string[] {
  const codes = new Set<string>();
  for (const concept of chapter.concepts) {
    const skills =
      concept.learningOutcomes?.flatMap((lo) => lo.skills) ??
      concept.skills ??
      [];
    for (const skill of skills) {
      for (const code of skill.misconceptionCodes) codes.add(code);
    }
  }
  return [...codes].sort();
}

/** Closed strength code set for a chapter. */
export function chapterStrengthCodes(chapter: ChapterOntology): string[] {
  const codes = new Set<string>();
  for (const concept of chapter.concepts) {
    const skills =
      concept.learningOutcomes?.flatMap((lo) => lo.skills) ??
      concept.skills ??
      [];
    for (const skill of skills) {
      for (const code of skill.strengthCodes) codes.add(code);
    }
  }
  return [...codes].sort();
}

/**
 * Validate that every code referenced by a chapter exists in the global registry
 * and that mastery weights sum to ~1.
 */
export function validateChapterAgainstRegistry(
  chapter: ChapterOntology,
  registry: GlobalRegistry,
): { ok: boolean; errors: string[] } {
  const idx = indexRegistry(registry);
  const errors: string[] = [];

  const weightSum = chapter.masteryFormula.terms.reduce((s, t) => s + t.weight, 0);
  if (Math.abs(weightSum - 1) > 1e-6) {
    errors.push(`masteryFormula weights sum to ${weightSum}, expected 1`);
  }

  for (const term of chapter.masteryFormula.terms) {
    if (!idx.concepts.has(term.conceptCode)) {
      errors.push(`Unknown concept in masteryFormula: ${term.conceptCode}`);
    }
  }

  for (const ind of chapter.indicatorCodes) {
    if (!idx.indicators.has(ind)) errors.push(`Unknown indicator: ${ind}`);
  }

  for (const concept of chapter.concepts) {
    if (!idx.concepts.has(concept.conceptCode)) {
      errors.push(`Unknown concept: ${concept.conceptCode}`);
    }
    const skillWirings: ChapterOntology['concepts'][0]['skills'] = [];
    if (concept.learningOutcomes?.length) {
      for (const lo of concept.learningOutcomes) {
        skillWirings.push(...lo.skills);
      }
    } else if (concept.skills?.length) {
      skillWirings.push(...concept.skills);
    } else {
      errors.push(`Concept ${concept.conceptCode} has no skills/learningOutcomes`);
    }
    for (const skill of skillWirings) {
      const sk = idx.skills.get(skill.skillCode);
      if (!sk) {
        errors.push(`Unknown skill: ${skill.skillCode}`);
        continue;
      }
      if (sk.conceptCode !== concept.conceptCode) {
        errors.push(
          `Skill ${skill.skillCode} belongs to ${sk.conceptCode}, wired under ${concept.conceptCode}`,
        );
      }
      for (const code of skill.misconceptionCodes) {
        if (!idx.misconceptions.has(code)) {
          errors.push(`Unknown misconception: ${code}`);
        }
      }
      for (const code of skill.strengthCodes) {
        if (!idx.strengths.has(code)) {
          errors.push(`Unknown strength: ${code}`);
        }
      }
    }
  }

  return { ok: errors.length === 0, errors };
}

export * from './ontology.types';
