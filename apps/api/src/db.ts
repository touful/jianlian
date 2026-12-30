import { PrismaClient } from './generated/prisma';

/**
 * 交互事务等待/执行上限，显式写出（数值与Prisma 6默认相同）。超时以P2028/P2024映射为503，
 * 客户端保留原批次并以同一操作标识重试；调整前需评估用户锁持有时间及PG statement_timeout。
 */
export const TRANSACTION_OPTIONS = { maxWait: 2000, timeout: 5000 } as const;

/** 全局唯一 Prisma 客户端（测试中通过传入 datasourceUrl 隔离数据库） */
export function createPrisma(databaseUrl?: string): PrismaClient {
  const raw = databaseUrl ?? process.env.DATABASE_URL;
  const timeout = process.env.PG_STATEMENT_TIMEOUT_MS;
  if (!timeout) return new PrismaClient({ transactionOptions: TRANSACTION_OPTIONS, ...(raw ? { datasources: { db: { url: raw } } } : {}) });
  if (!/^\d+$/.test(timeout) || Number(timeout) < 1000 || Number(timeout) > 120000 || !raw) throw new Error('PG_STATEMENT_TIMEOUT_MS须为1000至120000毫秒');
  const url = new URL(raw);
  url.searchParams.set('options', `${url.searchParams.get('options') ?? ''} -c statement_timeout=${timeout}`.trim());
  return new PrismaClient({ transactionOptions: TRANSACTION_OPTIONS, datasources: { db: { url: url.toString() } } });
}

export const prisma = createPrisma();
