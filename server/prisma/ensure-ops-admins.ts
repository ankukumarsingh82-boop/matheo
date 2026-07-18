/**
 * One-shot: promote/create Pilot review admins in the local DB.
 * Usage: npx ts-node --transpile-only prisma/ensure-ops-admins.ts
 */
import { PrismaClient } from '@prisma/client';
import * as bcrypt from 'bcrypt';

const prisma = new PrismaClient();

const ADMINS = [
  { email: 'ankukumarsingh82@gmail.com', name: 'Anku Admin' },
  { email: 'prakhar6217@gmail.com', name: 'Prakhar Admin' },
] as const;

async function main() {
  const passwordHash = await bcrypt.hash('password1234', 10);
  const examDate = new Date();
  examDate.setDate(examDate.getDate() + 150);

  for (const admin of ADMINS) {
    const user = await prisma.user.upsert({
      where: { email: admin.email },
      update: {
        role: 'ADMIN',
        name: admin.name,
        passwordHash,
        gradeLevel: null,
      },
      create: {
        email: admin.email,
        name: admin.name,
        role: 'ADMIN',
        passwordHash,
        examDate,
        targetGrade: 1,
        gradeLevel: null,
        country: 'IN',
      },
    });
    console.log(`OK ${user.email} role=${user.role} id=${user.id}`);
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
