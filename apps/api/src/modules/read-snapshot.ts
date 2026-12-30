import { Prisma, type PrismaClient } from '../generated/prisma';

/** 多步读取共用一个快照；事务内不写入，也不取得用户写锁。 */
export function readSnapshot<T>(db: PrismaClient, read: (tx: Prisma.TransactionClient) => Promise<T>) {
  return db.$transaction(read, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
}
