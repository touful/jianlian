import type { Prisma, PrismaClient } from '../../generated/prisma';
import { HttpError } from '../../plugins/error-handler';
import { lockUser, MAX_RETRY_AGE_MS, operationFingerprint, withReceipt } from '../mutate';
import type { CyclePlanInput } from '@jiansheng/shared';
import { assignTrainingDay, clearTrainingDay } from '../training-days/service';
import { deleteCyclePlan, saveCyclePlan } from '../training-days/cycles';
import { updateTrainingDayTypeText } from '../training-days/service';
import { authenticateMcpToken } from './token';

export type ScheduleAction =
  | { action: 'setDay'; date: string; dayTypeId: number | null }
  | { action: 'saveCycle'; planId?: number; plan: CyclePlanInput }
  | { action: 'deleteCycle'; planId: number };

/** MCP写入在锁内复核本次Token，撤销/重置后不能继续迟到写入。 */
export async function requireMcpToken(tx: Prisma.TransactionClient, userId: number, authorization: string | undefined) {
  if (await authenticateMcpToken(tx, authorization) !== userId) throw new HttpError('私人 Token 已失效', 401);
}
export const MCP_CONFLICT_MESSAGE = '操作标识已用于其他内容，请勿改变重试参数';

/** MCP显式操作ID与App回执共用存储；旧请求重试绝不能反过来覆盖较新的排期。 */
export async function writeSchedule(db: PrismaClient, userId: number, authorization: string | undefined,
  operationId: string, createdAt: string, input: ScheduleAction) {
  return withReceipt<Record<string, unknown>>(db, {
    userId, key: operationId, fingerprint: operationFingerprint('MCP', 'schedule', { createdAt, input }),
    verifyLocked: tx => requireMcpToken(tx, userId, authorization),
    conflictMessage: MCP_CONFLICT_MESSAGE,
    issuedAtMs: new Date(createdAt).getTime(), maxAgeMs: MAX_RETRY_AGE_MS,
    expiredMessage: '排期请求已过期或时间无效，请重新读取安排后创建新操作',
  }, async tx => input.action === 'saveCycle' ? await saveCyclePlan(tx, userId, input.plan, input.planId)
    : input.action === 'deleteCycle' ? await deleteCyclePlan(tx, userId, input.planId)
    : input.dayTypeId === null ? (await clearTrainingDay(tx, userId, input.date), { date: input.date, cleared: true })
    : { schedule: await assignTrainingDay(tx, userId, input.date, input.dayTypeId) });
}

/** 与 App 共用用户锁；锁内复核本次凭据，撤销/重置后不能继续迟到写入。 */
export async function updateDayTypeText(db: PrismaClient, userId: number, authorization: string | undefined,
  args: { dayTypeId: number; expectedUpdatedAt: string; plan?: string; notes?: string }) {
  return db.$transaction(async tx => {
    await lockUser(tx, userId);
    await requireMcpToken(tx, userId, authorization);
    // 明确构造白名单；工具参数和请求体都不能扩展到其他日类型字段。
    return updateTrainingDayTypeText(tx, userId, args.dayTypeId,
      { ...(args.plan === undefined ? {} : { plan: args.plan }), ...(args.notes === undefined ? {} : { notes: args.notes }) }, args.expectedUpdatedAt);
  });
}
