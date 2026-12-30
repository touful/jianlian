import { McpServer, type CallToolResult } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import type { Prisma, PrismaClient } from '../../generated/prisma';
import { HttpError } from '../../plugins/error-handler';
import type { RequestBudget } from '../request-budget';
import { visibleExerciseWhere } from '../exercises/visibility';
import { CYCLE_PLAN_DAY_TYPES_MAX, CYCLE_PLAN_NAME_MAX, RELEASE_VERSION, STAT_RANGES } from '@jiansheng/shared';
import { localTrainingDate, mcpDayRange, recentTrainingRange, trainingRange } from '../calendar-time';
import { matchesProfile } from '@jiansheng/shared';
import { entryTotals, exerciseHistory, exerciseProgress, exerciseSelect, readTrainingDetails, readTrainingDetailsInSnapshot, trainingWhere } from './queries';
import { readSnapshot } from '../read-snapshot';
import { trainingSummary } from '../training-analytics';
import { exerciseRecordPage } from '../training-analytics';
import { readDaySchedules, scheduleForDate, trainingPlan } from './plans';
import { updateDayTypeText, writeSchedule } from './writes';
import { restSettingsInput, restSettingsOutput, updateRestSettings } from './rest-settings';
import { listCyclePlans } from '../training-days/cycles';
import { TRAINING_PLAN_MAX_LENGTH, TRAINING_NOTES_MAX_LENGTH } from '../../schemas/training-day';
import { category, cyclePlansOutput, dateFields, dayOutput, exercisesOutput, finishedOnly, historyOutput, id, includeSetMetadata, limit, listOutput,
  page, planOutput, progressOutput, recordsOutput, scheduleOutput, scheduleSemantics, summaryOutput, trainingMeta, workoutCursor, workoutOutput, zone } from './schemas';
import { startedAtCursorWhere } from '../sql-fragments';

const annotations = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
function result(data: Record<string, unknown>): CallToolResult {
  const text = JSON.stringify(data);
  const payload = { content: [{ type: 'text' as const, text }], structuredContent: data };
  if (Buffer.byteLength(JSON.stringify(payload), 'utf8') > 256 * 1024) throw new HttpError('结果过大，请缩小查询范围或分页数量', 400);
  return payload;
}
/** 与筛选和分页无关：只说明ID本身不可见，避免把“不匹配query/category”误报为不存在。 */
async function missingExerciseIds(tx: Prisma.TransactionClient, userId: number, ids: number[]) {
  const visible = new Set((await tx.exercise.findMany({ where: { id: { in: ids }, ...visibleExerciseWhere(userId) }, select: { id: true } })).map(row => row.id));
  return [...new Set(ids)].filter(id => !visible.has(id)).sort((a, b) => a - b);
}
interface ToolLogger { error(data: Record<string, unknown>, message: string): void }
/** 非业务错误时给Agent的说明：写工具提示复用原参数，读工具提示稍后重试；按工具注册时选定。 */
const READ_FAILED = '查询暂时失败，请稍后重试或缩小范围';
const WRITE_UNCONFIRMED = '更新结果未确认，请复用原operationId、首次时间及参数重试，不要创建新操作';
const TEXT_UPDATE_FAILED = '更新暂时失败，请重新读取确认后再操作';
export async function runMcpTool(tool: string, task: () => Promise<Record<string, unknown>>, logger?: ToolLogger, fallback = READ_FAILED): Promise<CallToolResult> {
  try { return result(await task()); }
  catch (error) {
    if (!(error instanceof HttpError && error.statusCode < 500)) {
      logger?.error({ tool, errorType: error instanceof Error ? error.name : 'UnknownError',
        ...((error && typeof error === 'object' && 'code' in error && typeof error.code === 'string') ? { code: error.code.slice(0, 32) } : {}) }, 'MCP查询失败');
    }
    // 查询失败不能把 SQL、内部路径或数据库异常放入 Agent 上下文。
    return { isError: true, content: [{ type: 'text', text: error instanceof HttpError && error.statusCode < 500 ? error.message : fallback }] };
  }
}
/** 用户身份仅来自每请求验证的凭据。工具参数不接收 userId，不转发 Token 给普通 API。 */
export function createTrainingMcpServer(db: PrismaClient, userId: number, logger?: ToolLogger, authorization?: string, executionBudget?: RequestBudget): McpServer {
  // 执行额度随真实任务结束释放；HTTP断连/transport.close不能提前归还数据库执行名额。
  const safely = (tool: string, task: () => Promise<Record<string, unknown>>, fallback?: string) =>
    runMcpTool(tool, () => executionBudget ? executionBudget.run(userId, task) : task(), logger, fallback);
  const server = new McpServer({ name: 'jianlian', version: RELEASE_VERSION, title: '简练' }, {
    instructions: '私人训练查询，只见已同步云端数据；训练记录只读。update_rest_settings可改本人默认组间歇及动作覆盖（null跟随默认），先list_exercises读ID和当前设置；10–600整数秒，最多50动作，事务全成全败，不重启当前计时。只改变后续开始的休息。回执不是现态，重试复用原operationId/createdAt/参数，不覆盖后续设置；同账号手机未同步的本机设置不在查询内，补发可能覆盖云端。可用update_day_type_text修改本人日类型的计划说明与备注：先查training_plan获得ID和updatedAt，plan详细分段、notes简短提醒。说明修改只覆盖同类型未来日期。日程排期用set_schedule，先用get_cycle_plans获取服务器UTC+8今天；今天和过去不能修改。从明天起，单日安排和循环计划按最后成功写入覆盖，无来源优先级。新操作生成UUID，重试必须复用原operationId和参数。当天计划与执行用get_day_training的includePlan；统计优先用汇总和批量纪录；某动作最近几次的逐组表现用get_exercise_history，不必逐个读取整次训练。IANA时区，记录按开始日归属；未安排不等于休息。容量仅次数型kg×次数（含热身/未标注），静态秒数与有氧不计容量；工作组单列、RIR仅次数型，RPE为有氧；未知保持null。混合训练次数按训练ID去重，距离按有氧类型分列。',
  });
  server.registerTool('jianlian_get_cycle_plans', {
    description: '读取本人循环计划（最多100个）与服务器UTC+8今天today、可编辑起日editableFrom。起止日期均包含；dayTypeIds按开始日锚定循环。实际每天安排以get_training_plan为准，后续单日或其他计划可覆盖。',
    inputSchema: z.object({}).strict(), annotations,
    outputSchema: cyclePlansOutput,
  }, () => safely('jianlian_get_cycle_plans', () => listCyclePlans(db, userId)));
  const planInput = z.object({ name: z.string().trim().min(1).max(CYCLE_PLAN_NAME_MAX), startDate: z.iso.date(), endDate: z.iso.date(),
    dayTypeIds: z.array(id).min(1).max(CYCLE_PLAN_DAY_TYPES_MAX) }).strict();
  server.registerTool('jianlian_set_schedule', {
    description: '设置本人未来日历，不写训练记录。先查get_cycle_plans获取服务器UTC+8日期、training_plan获取日类型ID。setDay设置一天（dayTypeId=null明确清空）；saveCycle新建或完整替换planId对应循环，首尾包含、最多366天，1–31个日类型可重复，以startDate锚定，从明天起覆盖范围内全部安排，无论来自手动还是AI。deleteCycle仅清除该计划仍拥有的未来安排，不复活旧安排。今天/过去永不改。保存一次即新排期：operationId为新UUID、createdAt为首次操作时间ISO8601（可用get_cycle_plans的serverTime）；网络重试必须复用原ID及原时间/参数，超过6天的新写拒绝，重复请求只回旧回执，不覆盖后续操作。返回：setDay为{schedule}或清空{date,cleared:true}；saveCycle为{serverTime,today,editableFrom,timeZone,plan,assignedDays,clearedDays}；deleteCycle为{serverTime,today,editableFrom,timeZone,clearedDays}。assignedDays计批量写入日期，覆盖或内容相同也计入，并非新增/变化数；clearedDays计实际删除的本计划仍拥有的未来日期（保存仅范围外，删除全部）。回执不是现态，保存后用training_plan的includePlanText=false逐日回读。例：2026-10-12起算、服务器今天2026-10-15，只写10-16起，10-16仍为循环第5天，不重置相位。',
    inputSchema: z.object({ operationId: z.uuid(), createdAt: z.iso.datetime({ offset: true }), input: z.discriminatedUnion('action', [
      z.object({ action: z.literal('setDay'), date: z.iso.date(), dayTypeId: id.nullable() }).strict(),
      z.object({ action: z.literal('saveCycle'), planId: id.optional(), plan: planInput }).strict(),
      z.object({ action: z.literal('deleteCycle'), planId: id }).strict(),
    ]) }).strict(),
    outputSchema: scheduleOutput,
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
  }, args => safely('jianlian_set_schedule', () => writeSchedule(db, userId, authorization, args.operationId, args.createdAt, args.input), WRITE_UNCONFIRMED));
  server.registerTool('jianlian_list_workouts', {
    description: '读取训练摘要或最近N次。按本地开始日[fromDate,toDate)，最多90天，日期同时省略则近90日。按开始时间、ID倒序，nextCursor传cursor且保持筛选。默认排除零组，含未结束；limit默认20、最多50。includeDayTypes默认false，开启才读取本页日期的当前日历安排（非训练当时快照），不含长计划。',
    inputSchema: z.object({ ...dateFields, fromDate: dateFields.fromDate.optional(), toDate: dateFields.toDate.optional(),
      cursor: workoutCursor.optional(), limit, finishedOnly, hasSetsOnly: z.boolean().default(true), includeDayTypes: z.boolean().default(false) }).strict()
      .refine(args => (args.fromDate === undefined) === (args.toDate === undefined), 'fromDate 和 toDate 必须同时提供或同时省略'),
    outputSchema: listOutput, annotations,
  }, args => safely('jianlian_list_workouts', async () => {
    const range = args.fromDate ? trainingRange(args.fromDate, args.toDate!, args.timeZone, 90) : recentTrainingRange(90, args.timeZone);
    const cursor = args.cursor;
    return readSnapshot(db, async tx => {
      const rows = await tx.workout.findMany({ where: { ...trainingWhere(userId, range, args), ...startedAtCursorWhere(cursor) }, orderBy: [{ startedAt: 'desc' }, { id: 'desc' }], take: args.limit + 1,
        select: { id: true, startedAt: true, finishedAt: true, exercises: { orderBy: { order: 'asc' }, select: {
          id: true, exerciseId: true, exercise: { select: { name: true, category: true } } } } } });
      const items = rows.slice(0, args.limit);
      const totals = await entryTotals(tx, userId, items.map(w => w.id));
      const dates = args.includeDayTypes ? [...new Set(items.map(w => localTrainingDate(w.startedAt, args.timeZone)))].sort() : [];
      const schedules = args.includeDayTypes ? await readDaySchedules(tx, userId, dates) : undefined;
      return { fromDate: range.fromDate, toDate: range.toDate, timeZone: range.timeZone,
        workouts: items.map(w => {
          const exercises = w.exercises.map(e => ({ exerciseId: e.exerciseId, ...e.exercise, ...(totals.get(e.id) ?? { setCount: 0, volume: 0, durationSeconds: 0, cardioCount: 0, workSets: 0 }) }));
          return { id: w.id, startedAt: w.startedAt.toISOString(), finishedAt: w.finishedAt?.toISOString() ?? null, exercises,
            ...(args.includeDayTypes ? { date: localTrainingDate(w.startedAt, args.timeZone) } : {}),
            durationSeconds: exercises.reduce((sum, e) => sum + e.durationSeconds, 0), cardioCount: exercises.reduce((sum, e) => sum + e.cardioCount, 0), workSets: exercises.reduce((sum, e) => sum + e.workSets, 0),
            setCount: exercises.reduce((sum, e) => sum + e.setCount, 0), volume: Math.round(exercises.reduce((sum, e) => sum + e.volume, 0) * 100) / 100 };
        }), nextCursor: rows.length > args.limit ? { startedAt: items.at(-1)!.startedAt.toISOString(), id: items.at(-1)!.id } : null,
        ...(schedules ? { daySchedules: dates.map(date => ({ date, ...scheduleForDate(schedules, date) })), scheduleSemantics } : {}), ...trainingMeta };
    });
  }));
  server.registerTool('jianlian_get_workout', { description: '按训练ID读取完整实际记录与组号，按recordType/loadType解释字段：适用重量为kg，自重0仅表示明确无附加，null为未记录，unknown为含义未知；弹力带不使用公斤。非本人ID返回不存在。需要组时间/ID才传includeSetMetadata=true；最多2000组和2000个动作条目，超限报错不截断。',
    inputSchema: z.object({ workoutId: id, includeSetMetadata }).strict(), outputSchema: workoutOutput, annotations,
  }, args => safely('jianlian_get_workout', async () => ({ workout: (await readTrainingDetails(db, userId, [args.workoutId], args.includeSetMetadata))[0], ...trainingMeta })));
  server.registerTool('jianlian_get_day_training', { description: '按本地开始日读当天记录，含空/未结束训练，并返回当前日历日类型；includePlan=true才附当天计划快照（不代表训练当时计划）。无安排标unassigned，非休息日。ID升序分页，limit默认5最多10，nextCursor传afterId；最多2000组和2000个动作条目/页，多次训练超限减小limit；组元信息按需开启。',
    inputSchema: z.object({ date: z.iso.date(), timeZone: zone, afterId: id.optional(), limit: z.number().int().min(1).max(10).default(5), includeSetMetadata, includePlan: z.boolean().default(false) }).strict(),
    outputSchema: dayOutput, annotations,
  }, args => safely('jianlian_get_day_training', async () => {
    const range = mcpDayRange(args.date, args.timeZone);
    return readSnapshot(db, async tx => {
      const rows = await tx.workout.findMany({ where: { userId, startedAt: { gte: range.from, lt: range.to }, ...(args.afterId ? { id: { gt: args.afterId } } : {}) },
        select: { id: true }, orderBy: { id: 'asc' }, take: args.limit + 1 });
      const ids = rows.slice(0, args.limit);
      const workouts = await readTrainingDetailsInSnapshot(tx, userId, ids.map(row => row.id), args.includeSetMetadata);
      const schedules = await readDaySchedules(tx, userId, [args.date], args.includePlan);
      return { date: args.date, timeZone: args.timeZone, workouts, nextCursor: rows.length > args.limit ? ids.at(-1)!.id : null,
        daySchedule: scheduleForDate(schedules, args.date), scheduleSemantics, ...trainingMeta };
    });
  }));
  server.registerTool('jianlian_list_exercises', { description: '查找可见动作，query名称/别名/肌肉关键词、category主部位枚举，或ids按已知ID直接读取（1–50个，返回missingIds列出不可见ID）；条件可组合。ID升序分页，limit默认20、最多50，afterId传nextCursor。restSeconds是本人的动作休息覆盖，null跟随defaultRestSeconds；不返回目录时间戳。',
    inputSchema: z.object({ ids: z.array(id).min(1).max(50).optional().describe('已知动作ID，最多50个；不可见或不存在的ID列入missingIds'),
      query: z.string().max(50).optional(), category: category.optional(), ...page }).strict(), outputSchema: exercisesOutput, annotations,
  }, args => safely('jianlian_list_exercises', () => readSnapshot(db, async tx => {
    const idFilter = { ...(args.ids ? { in: args.ids } : {}), ...(args.afterId ? { gt: args.afterId } : {}) };
    const [rows, user] = await Promise.all([tx.exercise.findMany({ where: { ...visibleExerciseWhere(userId),
            ...(args.category ? { category: args.category } : {}), ...(args.ids || args.afterId ? { id: idFilter } : {}) }, orderBy: { id: 'asc' }, ...(args.query ? {} : { take: args.limit + 1 }),
      select: { ...exerciseSelect, userSettings: { where: { userId }, select: { restSeconds: true } } } }),
      tx.user.findUniqueOrThrow({ where: { id: userId }, select: { defaultRestSeconds: true } })]);
    const matched = args.query ? rows.filter(e => matchesProfile(e as Parameters<typeof matchesProfile>[0], args.query!)) : rows;
    const items = matched.slice(0, args.limit);
    return { exercises: items.map(({ userSettings, ...exercise }) => ({ ...exercise, restSeconds: userSettings[0]?.restSeconds ?? null })),
      defaultRestSeconds: user.defaultRestSeconds, nextCursor: matched.length > args.limit ? items.at(-1)!.id : null,
      ...(args.ids ? { missingIds: await missingExerciseIds(tx, userId, args.ids) } : {}) };
  })));

  server.registerTool('jianlian_update_rest_settings', {
    description: '仅修改本人的组间歇设置，不写训练/共享动作或正在进行的倒计时。先用list_exercises读取defaultRestSeconds、动作ID和restSeconds（null跟随默认）。defaultRestSeconds可省略；exercises可省略，提供时1–50个互不重复的可见动作，每项restSeconds为10–600整数秒或null（仅清该动作覆盖）；默认值也限10–600整数，不能null。至少提供一项。默认和全部动作原子提交，任一错误全回滚。operationId为新UUID，createdAt为首次操作ISO时间；重试必须原ID/时间/参数，超过6天的新写拒绝。返回本次成功快照，exercises仅含本次指定动作及当时effectiveRestSeconds；旧回执不是当前设置，不因重试覆盖较新值。保存后list_exercises回读。手机离线待同步设置未包含，之后补发可覆盖本次云端值。',
    inputSchema: restSettingsInput, outputSchema: restSettingsOutput,
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
  }, args => safely('jianlian_update_rest_settings', () => updateRestSettings(db, userId, authorization, args), WRITE_UNCONFIRMED));

  server.registerTool('jianlian_get_exercise_progress', { description: '单动作按本地训练开始日聚合趋势，跨午夜不拆日。range=7d/30d/90d/180d/365d，默认90d，含今天的完整日历窗口。maxWeight与maxReps独立统计，不能拼成实际一组或用于推算1RM。含未结束训练，可finishedOnly筛选。',
    inputSchema: z.object({ exerciseId: id, range: z.enum(['7d', '30d', '90d', '180d', '365d']).default('90d'), timeZone: zone, finishedOnly }).strict(),
    outputSchema: progressOutput, annotations,
  }, args => safely('jianlian_get_exercise_progress', () => readSnapshot(db, async tx => {
    const range = recentTrainingRange(STAT_RANGES.find(r => r.key === args.range)!.days!, args.timeZone);
    return { ...await exerciseProgress(tx, userId, args.exerciseId, range, args.finishedOnly),
      fromDate: range.fromDate, toDate: range.toDate, timeZone: args.timeZone, ...trainingMeta };
  })));

  server.registerTool('jianlian_get_exercise_history', { description: '单动作最近N次训练的逐组实际记录，用于对比上次表现或安排下次重量/次数。按训练开始时间、ID倒序，limit默认5次、最多20次；nextCursor原样传cursor继续更早记录，不限日期范围。只返回该动作的组，不含同次训练的其他动作；含未结束训练，可finishedOnly筛选。字段解释同get_workout，date按timeZone的开始日。每页最多2000组，超限报错不截断。',
    inputSchema: z.object({ exerciseId: id, timeZone: zone, limit: z.number().int().min(1).max(20).default(5).describe('训练次数，1–20，默认5'),
      cursor: workoutCursor.optional(), finishedOnly, includeSetMetadata }).strict(),
    outputSchema: historyOutput, annotations,
  }, args => safely('jianlian_get_exercise_history', () => readSnapshot(db, async tx => ({ ...await exerciseHistory(tx, userId, args), ...trainingMeta }))));

  server.registerTool('jianlian_get_training_summary', {
    description: '优先用于周报/月报：一次聚合训练天数、次数、组数、容量和部位分布；本地开始日[fromDate,toDate)，最多365天。groupBy=day/week，周一开始，边界周只统计查询区间。排除零组，默认包含未结束；时长只累计已结束训练。',
    inputSchema: z.object({ ...dateFields, groupBy: z.enum(['day', 'week']).default('week'), finishedOnly }).strict(),
    outputSchema: summaryOutput, annotations,
  }, args => safely('jianlian_get_training_summary', async () => ({ ...await readSnapshot(db, tx => trainingSummary(tx, userId,
    trainingRange(args.fromDate, args.toDate, args.timeZone, 365), args.finishedOnly, args.groupBy)),
    fromDate: args.fromDate, toDate: args.toDate, timeZone: args.timeZone, groupBy: args.groupBy, ...trainingMeta })));
  server.registerTool('jianlian_get_exercise_records', {
    description: '一次查询多动作历史最大记录重量及同一来源组次数，不估算1RM，不把辅助配重视为力量PR。仅可见且有组的动作；exerciseIds最多50个，也可category过滤。ID升序分页，limit默认20、最多50；afterId传nextCursor。',
    inputSchema: z.object({ exerciseIds: z.array(id).min(1).max(50).optional(), category: category.optional(), ...page }).strict(),
    outputSchema: recordsOutput, annotations,
  }, args => safely('jianlian_get_exercise_records', () => readSnapshot(db, async tx => {
    return { ...await exerciseRecordPage(tx, userId, args.afterId ?? 0, args.limit, args), weightUnit: 'kg', source: 'syncedCloud',
      recordDefinition: '仅抗阻用途外部/附加重量及同组次数；同重取次数最多，再取最新。不含自重、辅助、弹力带和未知负荷；不同口径不可直接比较' };
  })));

  server.registerTool('jianlian_get_training_plan', {
    description: '读取本人日类型和日历每日安排。includePlanText默认true，返回去重plans正文/备注字典及planRef，日期[fromDate,toDate)最多31天；false轻量核验最多366天，不查/不返回正文、plans或planRef，仍保留日期/status/dayTypeId/name/kind和目录updatedAt。省略日期则今天起7天。dayTypes.updatedAt表示目录类型版本，供文本冲突检查，不代表冻结日期的正文版本。未来日期文本跟随类型，今天/过去冻结已保存内容；未安排不是休息日。planRef仅本响应有效。类型ID升序分页，typeLimit默认20最多50；nextTypeCursor传afterTypeId，续页可includeSchedule=false避免重复。两种模式均有256KiB上限，不截断。',
    inputSchema: z.object({ ...dateFields, fromDate: dateFields.fromDate.optional(), toDate: dateFields.toDate.optional(),
      includeInactive: z.boolean().default(false).describe('默认目录仅启用类型；已安排日期仍保留停用类型快照'),
      typeLimit: z.number().int().min(1).max(50).default(20), afterTypeId: id.optional(),
      includeSchedule: z.boolean().default(true).describe('false只读目录，省略days；默认返回范围内每一天'),
      includePlanText: z.boolean().default(true).describe('true含plans/planRef且最多31天；false省略全部正文/备注、plans和planRef且最多366天，目录updatedAt保留') }).strict()
      .refine(args => (args.fromDate === undefined) === (args.toDate === undefined), 'fromDate 和 toDate 必须同时提供或同时省略'),
    outputSchema: planOutput, annotations,
  }, args => safely('jianlian_get_training_plan', () => trainingPlan(db, userId, args)));
  server.registerTool('jianlian_update_day_type_text', {
    description: '仅替换本人日类型的plan计划说明和notes备注，至少提供一个；省略保持当前类型值，空字符串清空。plan建议详细分段、编号，notes建议50–200字精简提醒。修改同步覆盖本人同类型UTC+8明天起的已安排日期；今天和过去不变，仅文本改变，训练记录保持。先查training_plan，用dayTypes.updatedAt填expectedUpdatedAt；冲突须重读，不盲目重试。相同目标文本不重复改写，响应不回显长正文。',
    inputSchema: z.object({ dayTypeId: id, expectedUpdatedAt: z.iso.datetime({ offset: true }),
      plan: z.string().max(TRAINING_PLAN_MAX_LENGTH).optional().describe('完整计划说明，最多4000字符；分段/编号纯文本，省略不改'),
      notes: z.string().max(TRAINING_NOTES_MAX_LENGTH).optional().describe('完整备注，最多2000字符；建议50–200字，省略不改') }).strict()
      .refine(args => args.plan !== undefined || args.notes !== undefined, '至少提供plan或notes'),
    outputSchema: z.object({ dayTypeId: id, name: z.string(), changed: z.boolean(), updatedAt: z.iso.datetime() }),
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
  }, args => safely('jianlian_update_day_type_text', () => updateDayTypeText(db, userId, authorization, args), TEXT_UPDATE_FAILED));
  return server;
}
