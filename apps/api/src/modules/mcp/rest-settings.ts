import * as z from 'zod/v4';
import { REST_SECONDS_MIN, REST_SECONDS_MAX } from '@jiansheng/shared';
import type { PrismaClient } from '../../generated/prisma';
import { MAX_RETRY_AGE_MS, operationFingerprint, withReceipt } from '../mutate';
import { setExerciseRest } from '../exercises/service';
import { MCP_CONFLICT_MESSAGE, requireMcpToken } from './writes';
import { id } from './schemas';

const seconds = z.number().int().min(REST_SECONDS_MIN).max(REST_SECONDS_MAX);
export const restSettingsInput = z.object({
  operationId: z.uuid(), createdAt: z.iso.datetime({ offset: true }),
  defaultRestSeconds: seconds.optional().describe('个人默认组间歇，单位秒；省略不改'),
  exercises: z.array(z.object({ exerciseId: id, restSeconds: seconds.nullable()
    .describe('个人动作覆盖秒数；null清除该动作覆盖并跟随默认') }).strict()).min(1).max(50).optional(),
}).strict().refine(args => args.defaultRestSeconds !== undefined || args.exercises !== undefined, '至少提供默认时长或动作覆盖')
  .refine(args => new Set(args.exercises?.map(e => e.exerciseId)).size === (args.exercises?.length ?? 0), '动作ID不能重复');
export const restSettingsOutput = z.object({ operationId: z.uuid(), defaultRestSeconds: seconds,
  exercises: z.array(z.object({ exerciseId: id, restSeconds: seconds.nullable(), effectiveRestSeconds: seconds })) });

/** 只写本人设置。默认值和覆盖与原回执一起提交，失败不保留部分结果。 */
export async function updateRestSettings(db: PrismaClient, userId: number, authorization: string | undefined,
  input: z.infer<typeof restSettingsInput>) {
  // 服务入口也验证白名单，避免未来内部调用绕过SDK的类型/数量约束。
  const args = restSettingsInput.parse(input);
  const { operationId, createdAt, defaultRestSeconds, exercises } = args;
  return withReceipt<z.infer<typeof restSettingsOutput>>(db, {
    userId, key: operationId, fingerprint: operationFingerprint('MCP', 'rest-settings', args),
    verifyLocked: tx => requireMcpToken(tx, userId, authorization),
    conflictMessage: MCP_CONFLICT_MESSAGE,
    issuedAtMs: new Date(createdAt).getTime(), maxAgeMs: MAX_RETRY_AGE_MS,
    expiredMessage: '设置请求已过期或时间无效，请重新读取设置后创建新操作',
  }, async tx => {
    const user = defaultRestSeconds === undefined
      ? await tx.user.findUniqueOrThrow({ where: { id: userId }, select: { defaultRestSeconds: true } })
      : await tx.user.update({ where: { id: userId }, data: { defaultRestSeconds }, select: { defaultRestSeconds: true } });
    // 复用App的可见性及用户隔离逻辑，系统动作也只写ExerciseSetting而非Exercise。
    for (const item of exercises ?? []) await setExerciseRest(tx, userId, item.exerciseId, item.restSeconds);
    return { operationId, defaultRestSeconds: user.defaultRestSeconds,
      exercises: (exercises ?? []).map(item => ({ ...item, effectiveRestSeconds: item.restSeconds ?? user.defaultRestSeconds })) };
  });
}
