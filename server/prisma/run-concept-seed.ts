import { PrismaClient } from '@prisma/client';
import { SUB_UNIT_MAP, UNIT_NAMES, UNIT_TO_GRADES } from '../src/common/enums/unit.enum';
import { seedConceptLessons } from './seed-concepts';

const prisma = new PrismaClient();

async function upsertUnits() {
  const units: Record<string, { id: string; subs: Record<string, string> }> = {};

  for (let i = 0; i < UNIT_NAMES.length; i++) {
    const name = UNIT_NAMES[i];
    const grades = UNIT_TO_GRADES[name] ?? [];
    const unit = await prisma.unit.upsert({
      where: { name },
      update: { order: i, gradeLevels: grades as any },
      create: { name, order: i, gradeLevels: grades as any },
    });

    const subs: Record<string, string> = {};
    const subList = SUB_UNIT_MAP[name] ?? [];
    for (let j = 0; j < subList.length; j++) {
      const sub = await prisma.subUnit.upsert({
        where: { unitId_name: { unitId: unit.id, name: subList[j] } },
        update: { order: j },
        create: { unitId: unit.id, name: subList[j], order: j },
      });
      subs[subList[j]] = sub.id;
    }

    units[name] = { id: unit.id, subs };
  }

  return units;
}

async function main() {
  if (process.env.NODE_ENV === 'production' && process.env.ALLOW_PROD_SEED !== '1') {
    console.error('Refusing in production. Set ALLOW_PROD_SEED=1');
    process.exit(1);
  }

  const heartbeat = setInterval(() => console.log(`[heartbeat] ${new Date().toISOString()}`), 30_000);
  try {
    console.log('📚 Seeding concept lessons only...');
    const units = await upsertUnits();
    const mathematics = await prisma.subject.upsert({
      where: { slug: 'mathematics' },
      update: { name: 'Mathematics', color: '#2563eb', order: 1, isVisible: true },
      create: { slug: 'mathematics', name: 'Mathematics', color: '#2563eb', order: 1 },
    });
    await seedConceptLessons(prisma, units, mathematics.id);
    console.log('✅ CONCEPT_SEED_COMPLETE');
  } finally {
    clearInterval(heartbeat);
  }
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
