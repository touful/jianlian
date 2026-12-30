import { PrismaClient } from '../src/generated/prisma';
import { SYSTEM_EXERCISES, seedExercises } from './seed-data';

const prisma = new PrismaClient();

async function main(): Promise<void> {
  const created = await seedExercises(prisma);
  console.log(`Seed 完成：新增 ${created} 个系统动作，共 ${SYSTEM_EXERCISES.length} 个预置项`);
}

main()
  .catch((error: unknown) => {
    console.error('Seed 失败:', error);
    process.exitCode = 1;
  })
  .finally(() => {
    void prisma.$disconnect();
  });
