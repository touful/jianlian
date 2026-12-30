import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { getApp, resetDb, createUser, authHeader, opKey, localDayRange } from './helpers';

let app: FastifyInstance;

/**
 * 用户数据隔离（整个系统最重要的安全规则）：
 * User A 无论如何不能读取 / 修改 / 删除 User B 的数据，
 * 包括直接猜测 API 参数。
 */
let userA: Awaited<ReturnType<typeof createUser>>;
let userB: Awaited<ReturnType<typeof createUser>>;

/** B 的私有资源 id 集合 */
let bWorkoutId: number;
let bStartedAt: Date;
let bWorkoutExerciseId: number;
let bSetId: number;
let bCustomExerciseId: number;

beforeAll(async () => {
  app = await getApp();
  await resetDb();

  userA = await createUser(app, 'iso-userA');
  userB = await createUser(app, 'iso-userB');

  // B 创建自定义动作 + 完整训练链
  const custom = await app.inject({
    method: 'POST',
    url: '/api/exercises',
    headers: { ...authHeader(userB), 'x-operation-id': opKey() },
    payload: { name: 'B的专属动作', category: '其他' },
  });
  bCustomExerciseId = custom.json().exercise.id;

  const workout = await app.inject({
    method: 'POST',
    url: '/api/workouts',
    headers: { ...authHeader(userB), 'x-operation-id': opKey() },
    payload: {},
  });
  bWorkoutId = workout.json().workout.id;
  bStartedAt = new Date(workout.json().workout.startedAt);

  const we = await app.inject({
    method: 'POST',
    url: '/api/workout-exercises',
    headers: { ...authHeader(userB), 'x-operation-id': opKey() },
    payload: { workoutId: bWorkoutId, exerciseId: bCustomExerciseId },
  });
  bWorkoutExerciseId = we.json().workoutExercise.id;

  const set = await app.inject({
    method: 'POST',
    url: '/api/workout-sets',
    headers: { ...authHeader(userB), 'x-operation-id': opKey() },
    payload: { workoutExerciseId: bWorkoutExerciseId, weight: 120, reps: 6 },
  });
  bSetId = set.json().set.id;
});

afterAll(async () => {
  await resetDb();
});

describe('读取隔离', () => {
  it('A 无法通过 GET /api/workouts/:id 读 B 的训练（404）', async () => {
    const res = await app.inject({
      method: 'GET',
      url: `/api/workouts/${bWorkoutId}`,
      headers: authHeader(userA),
    });
    expect(res.statusCode).toBe(404);
    expect(res.json().workout).toBeUndefined();
  });

  it('A 的时间范围查询结果不包含 B 的训练', async () => {
    const { from, to } = localDayRange(bStartedAt);
    const res = await app.inject({
      method: 'GET',
      url: `/api/workouts?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
      headers: authHeader(userA),
    });
    expect(res.statusCode).toBe(200);
    const ids = (res.json().workouts as Array<{ id: number }>).map((w) => w.id);
    expect(ids).not.toContain(bWorkoutId);
  });

  it('A 的动作库看不到 B 的自定义动作', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/exercises',
      headers: authHeader(userA),
    });
    const ids = (res.json().exercises as Array<{ id: number }>).map((e) => e.id);
    expect(ids).not.toContain(bCustomExerciseId);
  });

  it('A 查询 B 动作的统计得到空数据而非报错泄露', async () => {
    const res = await app.inject({
      method: 'GET',
      url: `/api/statistics/exercises/${bCustomExerciseId}?range=90d&timeZone=UTC`,
      headers: authHeader(userA),
    });
    expect(res.statusCode).toBe(404);
  });
});

describe('写入/修改/删除隔离', () => {
  it('A 不能向 B 的训练添加动作', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/workout-exercises',
      headers: { ...authHeader(userA), 'x-operation-id': opKey() },
      payload: { workoutId: bWorkoutId, exerciseId: 1 },
    });
    expect(res.statusCode).toBe(404);
  });

  it('A 不能向 B 的训练组写数据', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/workout-sets',
      headers: { ...authHeader(userA), 'x-operation-id': opKey() },
      payload: { workoutExerciseId: bWorkoutExerciseId, weight: 10, reps: 10 },
    });
    expect(res.statusCode).toBe(404);
  });

  it('A 不能修改 / 删除 B 的训练组', async () => {
    const edit = await app.inject({
      method: 'PUT',
      url: `/api/workout-sets/${bSetId}`,
      headers: { ...authHeader(userA), 'x-operation-id': opKey() },
      payload: { weight: 1, reps: 1 },
    });
    expect(edit.statusCode).toBe(404);

    const del = await app.inject({
      method: 'DELETE',
      url: `/api/workout-sets/${bSetId}`,
      headers: { ...authHeader(userA), 'x-operation-id': opKey() },
    });
    expect(del.statusCode).toBe(404);
  });

  it('A 不能编辑 / 删除 B 的自定义动作', async () => {
    const edit = await app.inject({
      method: 'PUT',
      url: `/api/exercises/${bCustomExerciseId}`,
      headers: { ...authHeader(userA), 'x-operation-id': opKey() },
      payload: { name: '改名' },
    });
    expect(edit.statusCode).toBe(404);

    const del = await app.inject({
      method: 'DELETE',
      url: `/api/exercises/${bCustomExerciseId}`,
      headers: { ...authHeader(userA), 'x-operation-id': opKey() },
    });
    expect(del.statusCode).toBe(404);
  });

  it('A 不能结束 B 的训练', async () => {
    const res = await app.inject({
      method: 'PUT',
      url: `/api/workouts/${bWorkoutId}/finish`,
      headers: { ...authHeader(userA), 'x-operation-id': opKey() },
    });
    expect(res.statusCode).toBe(404);
  });

  it('所有破坏尝试后，B 的数据完好无损', async () => {
    const res = await app.inject({
      method: 'GET',
      url: `/api/workouts/${bWorkoutId}`,
      headers: authHeader(userB),
    });
    expect(res.statusCode).toBe(200);
    const workout = res.json().workout;
    expect(workout.exercises).toHaveLength(1);
    expect(workout.exercises[0].sets[0].weight).toBe(120);
    expect(workout.exercises[0].sets[0].reps).toBe(6);
  });
});
