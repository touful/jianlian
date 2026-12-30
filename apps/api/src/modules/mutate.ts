import { createHash } from 'node:crypto';
import type { FastifyRequest } from 'fastify';
import type { Prisma, PrismaClient } from '../generated/prisma';
import { HttpError } from '../plugins/error-handler';
import { requireActiveSession } from './auth/session';
import { receiptValue, saveReceipt } from './receipts';
import { DAY_MS } from './calendar-time';

/** 用户行锁：同用户全部写操作串行化的统一入口（会话轮换与各业务模块共用同一协议） */
export async function lockUser(tx: Prisma.TransactionClient, userId: number): Promise<void> {
  await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${userId} FOR UPDATE`;
}
export function operationFingerprint(method: string, url: string, body: unknown): string {
  return createHash('sha256').update(JSON.stringify([method, url, body])).digest('hex');
}

/** 客户端首次提交时间允许超前服务器时钟的上限。 */
export const CLOCK_SKEW_MS = 10 * 60 * 1000;
/** 新写入的最长安全重试期（App批次、排期与MCP写入共用的协议常量）。 */
export const MAX_RETRY_AGE_MS = 6 * DAY_MS;

export interface ReceiptCodec<T> {
  encode: (value: T) => unknown;
  decode: (tx: Prisma.TransactionClient, value: unknown) => Promise<T>;
}

export interface ReceiptOptions<T> {
  userId: number;
  key: string;
  fingerprint: string;
  /** 锁内、读取回执前复核调用方凭据（App会话或MCP Token）。 */
  verifyLocked: (tx: Prisma.TransactionClient) => Promise<void>;
  /** 同一操作标识携带不同内容时的409说明。 */
  conflictMessage: string;
  /** 首次提交时间毫秒（无效为NaN）；undefined表示旧契约未提供，不做期限判断。 */
  issuedAtMs?: number;
  maxAgeMs?: number;
  expiredMessage?: string;
  codec?: ReceiptCodec<T>;
}

/**
 * 回执协议核心（与请求来源无关）：用户行锁 → 锁内凭据复核 → 原回执（指纹一致才重放）
 * → 新写期限 → 执行 → 保存回执，全部在同一事务。先查回执再判期限，防止回执清理后重放。
 */
export async function withReceipt<T>(db: PrismaClient, options: ReceiptOptions<T>,
  action: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  const { userId, key, fingerprint, codec } = options;
  return db.$transaction(async (tx) => {
    await lockUser(tx, userId);
    await options.verifyLocked(tx);
    const old = await tx.workoutMutation.findUnique({ where: { userId_key: { userId, key } } });
    if (old) {
      if (old.fingerprint !== fingerprint) throw new HttpError(options.conflictMessage, 409);
      const value = await receiptValue(tx, userId, old);
      return codec ? codec.decode(tx, value) : value as T;
    }
    if (options.maxAgeMs !== undefined && options.issuedAtMs !== undefined) {
      const at = options.issuedAtMs, now = Date.now();
      if (!Number.isFinite(at) || at > now + CLOCK_SKEW_MS || now - at > options.maxAgeMs) {
        throw new HttpError(options.expiredMessage ?? '请求已超出安全重试期限', 409);
      }
    }
    const result = await action(tx);
    await saveReceipt(tx, userId, key, fingerprint, codec ? codec.encode(result) : result);
    return result;
  });
}

export interface MutateOptions<T> {
  /** 带`x-operation-created-at`时的新写期限；旧单组契约未带时间头则不判断。 */
  maxRetryAgeMs?: number;
  verifyLocked?: (tx: Prisma.TransactionClient) => Promise<void>;
  receipt?: ReceiptCodec<T>;
}

/**
 * 统一写路径：用户行锁 + 事务 + 幂等回执。
 * 所有业务模块的写操作必须经此进入，与彼此及会话变更互斥——
 * 例如"删除无历史动作"与"并发把该动作加入训练"不允许交错（级联删除会吞掉新记录）。
 * 操作标识强制必带：客户端失败重试必须复用标识和原始输入（0.1.3 起不再兼容无标识客户端）。
 */
export async function mutate<T>(db: PrismaClient, request: FastifyRequest,
  action: (tx: Prisma.TransactionClient) => Promise<T>, options: MutateOptions<T> = {}): Promise<T> {
  const key = request.headers['x-operation-id'];
  if (typeof key !== 'string' || !/^[0-9a-f-]{36}$/.test(key)) {
    throw new HttpError('操作标识缺失或无效，请升级应用到最新版本', 400);
  }
  // 持久恢复客户端提供首次提交时间。旧单组契约允许无时间头：不能用服务器当前时间/训练时间推测原操作年龄。
  // 回执清理后此类请求无法区分首次新增和超期重放；保留兼容，不声称安全过期保护。
  // 完整解决需要版本化契约或持久去重标记及清理策略协同，不能仅在此强制补头。
  const issued = request.headers['x-operation-created-at'];
  const issuedAtMs = issued === undefined ? undefined : typeof issued === 'string' && /^\d{13}$/.test(issued) ? Number(issued) : NaN;
  return withReceipt(db, {
    userId: request.userId, key, fingerprint: operationFingerprint(request.method, request.url, request.body),
    verifyLocked: async tx => {
      await requireActiveSession(tx, request.userId, request.sessionId);
      await options.verifyLocked?.(tx);
    },
    conflictMessage: '重试内容发生变化，请先确认原操作结果',
    issuedAtMs, maxAgeMs: options.maxRetryAgeMs, expiredMessage: '待确认记录已超出安全重试期限，请先核对原训练',
    codec: options.receipt,
  }, action);
}
