import { PrismaClient } from '@prisma/client';
import { rebuildClass12Mastery } from '../modules/concept-lessons/class12-mastery-rebuild';

const prisma = new PrismaClient();
const APPLY = process.argv.includes('--apply');

rebuildClass12Mastery(prisma, { apply: APPLY })
  .then((result) => {
    console.log(JSON.stringify(result, null, 2));
  })
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
