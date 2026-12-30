import { createHash } from 'node:crypto';
import { Prisma } from '../generated/prisma';
import { HttpError } from '../plugins/error-handler';
import { DAY_MS } from './calendar-time';

type Tx = Prisma.TransactionClient;
export const RECEIPT_MAX_BYTES = 4 * 1024 * 1024;
export const RECEIPT_USER_DAILY_BYTES = 64 * 1024 * 1024;
const RETENTION_MS = 7 * DAY_MS;

/** 查旧操作必须先于任何新增配额检查；引用只按同用户复合键读取，绝不重查当前训练。 */
export async function receiptValue(tx: Tx, userId: number, row: { result: unknown; snapshotHash?: string | null }): Promise<unknown> {
  if (!row.snapshotHash) return row.result;
  const snapshot = await tx.receiptSnapshot.findUnique({ where: { userId_hash: { userId, hash: row.snapshotHash } } });
  if (!snapshot) throw new HttpError('原回执快照不可用，请保留本机记录并核对；不会重新提交', 409);
  return snapshot.result;
}

/** 调用方持用户锁。无数据变化也保留独立操作身份，但完全相同的大结果共用不可变快照。 */
export async function saveReceipt(tx: Tx, userId: number, key: string, fingerprint: string, value: unknown): Promise<void> {
  const text = JSON.stringify(value ?? null), size = Buffer.byteLength(text, 'utf8');
  if (size > RECEIPT_MAX_BYTES) throw new HttpError('本次回执超过4MiB，请减小批次；不会部分保存', 400);
  const result = JSON.parse(text) as Prisma.InputJsonValue;
  const hash = size >= 4096 ? createHash('sha256').update(text).digest('hex') : null;
  const existing = hash ? await tx.receiptSnapshot.findUnique({ where: { userId_hash: { userId, hash } } }) : null;
  // 哈希碰撞不能错误返回另一份成功快照；JSONB不保证属性顺序，比较时递归规范化。
  if (existing && canonical(existing.result) !== canonical(result)) throw new HttpError('回执摘要冲突，请保留原请求并联系维护者', 409);
  const chargedBytes = (existing ? 0 : size) + 256;
  const since = new Date(Date.now() - DAY_MS);
  const usage = await tx.workoutMutation.aggregate({ where: { userId, createdAt: { gte: since } }, _count: true, _sum: { chargedBytes: true } });
  if (usage._count >= 10000 || (usage._sum.chargedBytes ?? 0) + chargedBytes > RECEIPT_USER_DAILY_BYTES) {
    throw new HttpError('新增操作达到安全额度，请保留本机记录，稍后使用原操作标识重试', 429);
  }
  // 固定行锁定顺序；数据库持久预算同时约束多用户/多进程，不增加进程内无限队列。
  for (const [scope, duration, maxCount, maxBytes] of [
    ['minute', 60000, 600, 32 * 1024 * 1024],
    ['day', DAY_MS, 50000, 512 * 1024 * 1024],
  ] as const) {
    const window = new Date(Math.floor(Date.now() / duration) * duration);
    const rows = await tx.$queryRaw<Array<{ scope: string }>>`
      INSERT INTO "ReceiptBudget" (scope,"window",count,bytes) VALUES (${scope},${window},1,${chargedBytes}::bigint)
      ON CONFLICT (scope) DO UPDATE SET
        "window"=GREATEST("ReceiptBudget"."window",EXCLUDED."window"),
        count=CASE WHEN "ReceiptBudget"."window"<EXCLUDED."window" THEN 1 ELSE "ReceiptBudget".count+1 END,
        bytes=CASE WHEN "ReceiptBudget"."window"<EXCLUDED."window" THEN EXCLUDED.bytes ELSE "ReceiptBudget".bytes+EXCLUDED.bytes END
      WHERE "ReceiptBudget"."window"<EXCLUDED."window" OR
        ("ReceiptBudget".count<${maxCount} AND "ReceiptBudget".bytes+EXCLUDED.bytes<=${maxBytes}::bigint)
      RETURNING scope`;
    if (!rows.length) throw new HttpError('服务新增操作繁忙，请保留本机记录，稍后使用原操作标识重试', 429);
  }
  if (hash && !existing) await tx.receiptSnapshot.create({ data: { userId, hash, result, byteSize: size } });
  await tx.workoutMutation.create({ data: { userId, key, fingerprint, result: hash ? { snapshotVersion: 1 } : result,
    snapshotHash: hash, chargedBytes } });
}
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value !== null && typeof value === 'object') return `{${Object.keys(value).sort().map(k => `${JSON.stringify(k)}:${canonical((value as Record<string, unknown>)[k])}`).join(',')}}`;
  return JSON.stringify(value);
}

/** 调用方持用户锁。保留resolve引用的原回执，不能先清目标后留下悬空恢复引用。 */
export async function pruneUserReceipts(tx: Tx, userId: number): Promise<void> {
  const before = new Date(Date.now() - RETENTION_MS);
  await tx.$executeRaw`
    DELETE FROM "WorkoutMutation" m WHERE m."userId"=${userId} AND m."createdAt"<${before}
      AND NOT EXISTS (SELECT 1 FROM "WorkoutMutation" r WHERE r."userId"=m."userId"
        AND r."createdAt">=${before} AND r.result->>'syncReceiptKey'=m.key)`;
  await tx.receiptSnapshot.deleteMany({ where: { userId, mutations: { none: {} } } });
}
