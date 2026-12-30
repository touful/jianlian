import type { FastifyInstance } from 'fastify';
import { Type } from '@sinclair/typebox';
import { MAX_RETRY_AGE_MS, mutate } from '../mutate';
import { receiptValue } from '../receipts';
import { readSnapshot } from '../read-snapshot';
import { DAY_MS, parseTimestamp } from '../calendar-time';
import type { TrainingSyncOperation, TrainingSyncResult, RecordValues } from '@jiansheng/shared';
import { syncTraining, trainingSyncSchema, isClosedSync, resolveTrainingSync, syncResolutionReceipt } from './sync';
import { previousPerformances } from './shortcuts';
import { currentExerciseSummaries, previousMaxAverages } from './history';
import {
  addWorkoutExercise,
  addWorkoutSets,
  createWorkout,
  deleteWorkoutExercise,
  deleteWorkoutSet,
  finishWorkout,
  getWorkout,
  listWorkouts,
  updateWorkoutSet,
  WorkoutError,
} from './service';
import {
  createWorkoutBodySchema,
  createWorkoutExerciseBodySchema,
  createWorkoutSetBodySchema,
  updateWorkoutSetBodySchema,
  workoutListQuerySchema,
} from '../../schemas/workout';
import { idParamSchema } from '../../schemas/id';
import { strictRecordValidatorCompiler } from '../../validation';

export async function workoutRoutes(app: FastifyInstance): Promise<void> {
  app.post<{ Body: { operations: TrainingSyncOperation[] } }>('/sync', {
    validatorCompiler: strictRecordValidatorCompiler, preHandler: [app.authenticate], schema: { body: trainingSyncSchema },
  }, async request => {
    // 原回执指纹使用完整URL，resolve使用固定资源路径；新提交不接受无意义query。
    if (request.url !== '/api/workouts/sync') throw new WorkoutError('同步接口须使用规范路径且不接受查询参数', 400);
    const issued = request.headers['x-operation-created-at'];
    if (typeof issued !== 'string' || !/^\d{13}$/.test(issued)) throw new WorkoutError('同步请求缺少原始时间，请更新应用后重试', 400);
    const result = await mutate(app.db, request, tx => syncTraining(tx, request.userId, request.body.operations), { maxRetryAgeMs: MAX_RETRY_AGE_MS });
    if (isClosedSync(result)) throw new WorkoutError('原批次已核对关闭，请继续同步重建的记录', 409);
    return result;
  });
  app.post<{ Params: { key: string }; Body: { operations: TrainingSyncOperation[] } }>('/sync/:key/resolve', {
    validatorCompiler: strictRecordValidatorCompiler, preHandler: [app.authenticate], schema: { params: Type.Object({ key: Type.String({ pattern: '^[0-9a-f-]{36}$' }) }), body: trainingSyncSchema },
  }, async request => mutate(app.db, request, tx => resolveTrainingSync(tx, request.userId, request.params.key, request.body.operations),
    { receipt: syncResolutionReceipt(request.userId, request.params.key) }));
  // 超期或未知结果只查原回执；不能用新的操作标识重放整个批次。
  app.get<{ Params: { key: string } }>('/sync/:key', {
    validatorCompiler: strictRecordValidatorCompiler, preHandler: [app.authenticate], schema: { params: Type.Object({ key: Type.String({ pattern: '^[0-9a-f-]{36}$' }) }) },
  }, async request => {
    return readSnapshot(app.db, async tx => {
      const row = await tx.workoutMutation.findUnique({ where: { userId_key: { userId: request.userId, key: request.params.key } } });
      const result = row ? await receiptValue(tx, request.userId, row) as TrainingSyncResult : undefined;
      return { result: result?.ids && Array.isArray(result.workouts) ? result : null };
    });
  });
  // 按设备本地月边界查询；不截断月份、不传输逐组记录。
  app.get<{ Querystring: { from: string; to: string } }>('/history', {
    preHandler: [app.authenticate],
    schema: { querystring: Type.Object({ from: Type.String({ format: 'date-time' }), to: Type.String({ format: 'date-time' }) }) },
  }, async request => {
    const from = parseTimestamp(request.query.from); const to = parseTimestamp(request.query.to);
    if (to <= from || to.getTime() - from.getTime() > 32 * DAY_MS) throw new WorkoutError('历史查询范围应为一个月以内', 400);
    return readSnapshot(app.db, async db => {
      const [rows, latest] = await Promise.all([
        db.workout.findMany({ where: { userId: request.userId, startedAt: { gte: from, lt: to } },
          orderBy: [{ startedAt: 'desc' }, { id: 'desc' }], select: { id: true, startedAt: true, finishedAt: true,
            exercises: { orderBy: { order: 'asc' }, select: { id: true, exerciseId: true, exercise: { select: { name: true, category: true } } } } } }),
        db.workout.findFirst({ where: { userId: request.userId }, orderBy: [{ startedAt: 'desc' }, { id: 'desc' }], select: { startedAt: true } }),
      ]);
      const workoutIds = rows.map(row => row.id);
      const [averages, currentSummaries] = await Promise.all([
        previousMaxAverages(db, request.userId, workoutIds),
        currentExerciseSummaries(db, request.userId, workoutIds),
      ]);
      return { latestStartedAt: latest?.startedAt.toISOString() ?? null, workouts: rows.map(row => ({
        id: row.id, startedAt: row.startedAt.toISOString(), finishedAt: row.finishedAt?.toISOString() ?? null,
        exerciseSummaries: row.exercises.map(e => {
          const current = currentSummaries.get(e.id);
          return { id: e.id, exerciseId: e.exerciseId, name: e.exercise.name,
            setCount: current?.setCount ?? 0,
            maxWeight: current?.maxWeight ?? null, durationSeconds: current?.durationSeconds ?? 0, cardioCount: current?.cardioCount ?? 0,
            previousMaxAverage: averages.get(`${row.id}:${e.exerciseId}`) ?? null };
        }),
        exerciseNames: row.exercises.map(e => e.exercise.name), categories: [...new Set(row.exercises.map(e => e.exercise.category))],
        exerciseCount: row.exercises.length,
        setCount: row.exercises.reduce((sum, e) => sum + (currentSummaries.get(e.id)?.setCount ?? 0), 0),
      })) };
    });
  });
  app.get<{ Querystring: { from?: string; to?: string; limit?: number; cursorStartedAt?: string; cursorId?: number } }>(
    '/',
    { preHandler: [app.authenticate], schema: { querystring: workoutListQuerySchema } },
    async (request) => {
      let range: { from: Date; to: Date } | undefined;
      const { from, to } = request.query;
      if (from || to) {
        const toDate = to ? parseTimestamp(to) : new Date(Date.now() + DAY_MS);
        // 只传 to 时从上界回溯最大窗口：旧实现缺省"十年前"，导致单传近期 to 必然触发 366 天上限的 400
        const fromDate = from ? parseTimestamp(from) : new Date(toDate.getTime() - 366 * DAY_MS);
        if (toDate <= fromDate) throw new WorkoutError('结束时间必须晚于开始时间', 400);
        if (toDate.getTime() - fromDate.getTime() > 366 * DAY_MS) {
          throw new WorkoutError('时间范围过长（最多 366 天）', 400);
        }
        range = { from: fromDate, to: toDate };
      }
      const { cursorStartedAt, cursorId, limit } = request.query;
      if ((cursorStartedAt === undefined) !== (cursorId === undefined)) throw new WorkoutError('分页时间与编号必须同时提供', 400);
      const cursor = cursorStartedAt === undefined ? undefined : { startedAt: parseTimestamp(cursorStartedAt), id: cursorId! };
      return readSnapshot(app.db, tx => listWorkouts(tx, request.userId, range, { limit: limit ?? 50, cursor }));
    },
  );

  app.post(
    '/',
    { preHandler: [app.authenticate], schema: { body: createWorkoutBodySchema } },
    async (request, reply) => {
      const workout = await mutate(app.db, request, tx => createWorkout(tx, request.userId));
      void reply.status(201);
      return { workout };
    },
  );

  app.get<{ Params: { id: string } }>(
    '/:id',
    { preHandler: [app.authenticate], schema: { params: idParamSchema } },
    async (request) => {
      return { workout: await readSnapshot(app.db, tx => getWorkout(tx, request.userId, Number(request.params.id))) };
    },
  );

  app.put<{ Params: { id: string } }>(
    '/:id/finish',
    { preHandler: [app.authenticate], schema: { params: idParamSchema } },
    async (request) => {
      return { workout: await mutate(app.db, request,
        tx => finishWorkout(tx, request.userId, Number(request.params.id))) };
    },
  );
}

export async function workoutExerciseRoutes(app: FastifyInstance): Promise<void> {
  // 上次表现统一走批量端点：一次请求取全部条目（0.1.3 起移除单条版，不再兼容旧 APK）
  app.get<{ Querystring: { ids: string } }>('/previous-batch', {
    preHandler: [app.authenticate],
    schema: { querystring: Type.Object({ ids: Type.String({ minLength: 1, maxLength: 600 }) }) },
  }, async request => {
    const ids = [...new Set(request.query.ids.split(',').map(Number))];
    if (!ids.length || ids.length > 50 || ids.some(n => !Number.isInteger(n) || n <= 0)) {
      throw new WorkoutError('ids 参数无效', 400);
    }
    const previousById = await previousPerformances(app.db, request.userId, ids);
    return { previousById };
  });
  app.post<{ Body: { workoutId: number; exerciseId: number } }>(
    '/',
    { preHandler: [app.authenticate], schema: { body: createWorkoutExerciseBodySchema } },
    async (request, reply) => {
      const { workoutId, exerciseId } = request.body;
      const we = await mutate(app.db, request, tx => addWorkoutExercise(tx, request.userId, workoutId, exerciseId));
      void reply.status(201);
      return { workoutExercise: we };
    },
  );

  app.delete<{ Params: { id: string } }>(
    '/:id',
    { preHandler: [app.authenticate], schema: { params: idParamSchema } },
    async (request, reply) => {
      await mutate(app.db, request, tx => deleteWorkoutExercise(tx, request.userId, Number(request.params.id)));
      void reply.status(204);
    },
  );
}

export async function workoutSetRoutes(app: FastifyInstance): Promise<void> {
  app.get<{ Querystring: { ids: string } }>('/receipts', {
    validatorCompiler: strictRecordValidatorCompiler, preHandler: [app.authenticate],
    schema: { querystring: Type.Object({ ids: Type.String({ minLength: 1, maxLength: 1850 }) }) },
  }, async request => {
    const keys = [...new Set(request.query.ids.split(','))];
    if (keys.length > 50 || keys.some(key => !/^[0-9a-f-]{36}$/.test(key))) throw new WorkoutError('操作标识无效', 400);
    return readSnapshot(app.db, async tx => {
      const rows = await tx.workoutMutation.findMany({ where: { userId: request.userId, key: { in: keys } } });
      const receipts = await Promise.all(rows.map(async row => {
        const result = await receiptValue(tx, request.userId, row) as { id?: unknown; workoutExerciseId?: unknown } | null;
        return result && Number.isInteger(result.id) && Number.isInteger(result.workoutExerciseId)
          ? [{ key: row.key, setId: result.id, entryId: result.workoutExerciseId }] : [];
      }));
      return { receipts: receipts.flat() };
    });
  });
  app.post<{ Body: { workoutExerciseId: number; supplement?: boolean } & RecordValues }>(
    '/',
    { validatorCompiler: strictRecordValidatorCompiler, preHandler: [app.authenticate], schema: { body: createWorkoutSetBodySchema } },
    async (request, reply) => {
      const { workoutExerciseId, supplement, ...fields } = request.body;
      // 0.2.5 及旧 pending 的补记请求没有 supplement（即使有时间头）。仅此旧路由
      // 缺省时保留历史补记；新批次必传 boolean，显式 false 的单组同样执行结束校验。
      // 不向 body 写默认值，避免改变已保存回执的指纹，破坏升级前未知结果的重试。
      const set = await mutate(app.db, request,
        async tx => (await addWorkoutSets(tx, request.userId, [{ ...fields, workoutExerciseId, supplement: supplement ?? true }]))[0]!, { maxRetryAgeMs: MAX_RETRY_AGE_MS });
      void reply.status(201);
      return { set };
    },
  );

  app.put<{ Params: { id: string }; Body: Partial<RecordValues> }>(
    '/:id',
    { validatorCompiler: strictRecordValidatorCompiler, preHandler: [app.authenticate], schema: { params: idParamSchema, body: updateWorkoutSetBodySchema } },
    async (request) => {
      const set = await mutate(app.db, request,
        tx => updateWorkoutSet(tx, request.userId, Number(request.params.id), request.body));
      return { set };
    },
  );

  app.delete<{ Params: { id: string } }>(
    '/:id',
    { validatorCompiler: strictRecordValidatorCompiler, preHandler: [app.authenticate], schema: { params: idParamSchema } },
    async (request, reply) => {
      await mutate(app.db, request, tx => deleteWorkoutSet(tx, request.userId, Number(request.params.id)));
      void reply.status(204);
    },
  );
}
