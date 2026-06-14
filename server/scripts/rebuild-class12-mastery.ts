/**
 * Guarded Class 12 mastery repair.
 *
 * Scope only:
 * - ConceptLesson / ConceptStep / ConceptProgress for CLASS_12
 * - ContentDraft linked to those lessons
 * - Problem rows linked to those lessons
 *
 * It explicitly does NOT touch:
 * - SubUnit
 * - Concept
 * - MarkingScheme
 * - generic unlinked problems
 *
 * It MAY ensure the chapter-level Unit rows for Class 12 exist so the rebuilt
 * mastery lessons can bind to the current curriculum structure and link OCR
 * practice problems correctly.
 *
 * Behavior:
 * - linked problems with no attempts/wrong-notes are hard-deleted
 * - linked problems with user history are unlinked from mastery (conceptLessonId=null)
 *   so the old rows stop appearing in curriculum mastery without destroying
 *   unrelated user records
 *
 * Run:
 *   cd server
 *   npx ts-node scripts/rebuild-class12-mastery.ts          # dry run
 *   npx ts-node scripts/rebuild-class12-mastery.ts --apply  # apply
 */
import { PrismaClient } from '@prisma/client';
import { rebuildClass12Mastery } from '../src/modules/concept-lessons/class12-mastery-rebuild';

const prisma = new PrismaClient();
const APPLY = process.argv.includes('--apply');

async function main() {
  const result = await rebuildClass12Mastery(prisma, { apply: APPLY });
  console.log(JSON.stringify(result, null, 2));
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
