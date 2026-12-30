import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { getApp, resetDb, createUser, authHeader, opKey, localDayRange } from './helpers';

let app: FastifyInstance;

beforeAll(async () => {
  app = await getApp();
  await resetDb();
});

afterAll(async () => {
  await resetDb();
});

/** 找系统动作 id */
async function sysExerciseId(user: { accessToken: string }, name: string): Promise<number> {
  const res = await app.inject({
    method: 'GET',
    url: '/api/exercises',
    headers: { authorization: `Bearer ${user.accessToken}` },
  });
  const found = (res.json().exercises as Array<{ id: number; name: string }>).find(
    (e) => e.name === name,
  );
  if (!found) throw new Error(`未找到动作 ${name}`);
  return found.id;
}

describe('训练全流程', () => {
  it('创建训练 → 添加动作 → 记录数组 → 查询当天记录', async () => {
    const user = await createUser(app, 'wo-user1');

    // 1. 创建训练
    const workoutRes = await app.inject({
      method: 'POST',
      url: '/api/workouts',
      headers: { ...authHeader(user), 'x-operation-id': opKey() },
      payload: {},
    });
    expect(workoutRes.statusCode).toBe(201);
    const workoutId = workoutRes.json().workout.id;
    const startedAt = new Date(workoutRes.json().workout.startedAt);

    // 2. 添加卧推 + 高位下拉
    const benchId = await sysExerciseId(user, '卧推');
    const pulldownId = await sysExerciseId(user, '高位下拉');
    const we1 = await app.inject({
      method: 'POST',
      url: '/api/workout-exercises',
      headers: { ...authHeader(user), 'x-operation-id': opKey() },
      payload: { workoutId, exerciseId: benchId },
    });
    expect(we1.statusCode).toBe(201);
    const we2 = await app.inject({
      method: 'POST',
      url: '/api/workout-exercises',
      headers: { ...authHeader(user), 'x-operation-id': opKey() },
      payload: { workoutId, exerciseId: pulldownId },
    });
    expect(we2.statusCode).toBe(201);

    // 3. 卧推 3 组：80x10 / 80x9 / 75x10
    const we1Id = we1.json().workoutExercise.id;
    for (const [weight, reps] of [[80, 10], [80, 9], [75, 10]] as const) {
      const setRes = await app.inject({
        method: 'POST',
        url: '/api/workout-sets',
        headers: { ...authHeader(user), 'x-operation-id': opKey() },
        payload: { workoutExerciseId: we1Id, weight, reps },
      });
      expect(setRes.statusCode).toBe(201);
    }
    await app.inject({
      method: 'POST',
      url: '/api/workout-sets',
      headers: { ...authHeader(user), 'x-operation-id': opKey() },
      payload: { workoutExerciseId: we2.json().workoutExercise.id, weight: 60, reps: 12 },
    });

    // 4. 按训练开始所在本地日范围查询（不随用例跨越午夜漂移）
    const { from, to } = localDayRange(startedAt);
    const today = await app.inject({
      method: 'GET',
      url: `/api/workouts?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
      headers: authHeader(user),
    });
    expect(today.statusCode).toBe(200);
    const workouts = today.json().workouts as Array<{
      id: number;
      exercises: Array<{ exercise: { name: string }; sets: Array<{ weight: number; reps: number }> }>;
    }>;
    expect(workouts).toHaveLength(1);
    const bench = workouts[0]!.exercises.find((e) => e.exercise.name === '卧推')!;
    expect(bench.sets.map((s) => `${s.weight}x${s.reps}`)).toEqual(['80x10', '80x9', '75x10']);
  });

  it('非法数据被拒绝：负重量、0 次数、非法字符串', async () => {
    const user = await createUser(app, 'wo-user2');
    const workout = await app.inject({
      method: 'POST',
      url: '/api/workouts',
      headers: { ...authHeader(user), 'x-operation-id': opKey() },
      payload: {},
    });
    const we = await app.inject({
      method: 'POST',
      url: '/api/workout-exercises',
      headers: { ...authHeader(user), 'x-operation-id': opKey() },
      payload: { workoutId: workout.json().workout.id, exerciseId: await sysExerciseId(user, '深蹲') },
    });
    const weId = we.json().workoutExercise.id;

    for (const bad of [
      { weight: -5, reps: 10 },
      { weight: 100, reps: 0 },
      { weight: 100, reps: -1 },
      { weight: 100, reps: 1.5 },
      { weight: 'abc' as unknown as number, reps: 5 },
    ]) {
      const res = await app.inject({
        method: 'POST',
        url: '/api/workout-sets',
        headers: { ...authHeader(user), 'x-operation-id': opKey() },
        payload: { workoutExerciseId: weId, ...bad },
      });
      expect(res.statusCode).toBe(400);
    }
  });

  it('修改与删除训练组', async () => {
    const user = await createUser(app, 'wo-user3');
    const workout = await app.inject({
      method: 'POST',
      url: '/api/workouts',
      headers: { ...authHeader(user), 'x-operation-id': opKey() },
      payload: {},
    });
    const we = await app.inject({
      method: 'POST',
      url: '/api/workout-exercises',
      headers: { ...authHeader(user), 'x-operation-id': opKey() },
      payload: { workoutId: workout.json().workout.id, exerciseId: await sysExerciseId(user, '硬拉') },
    });
    const weId = we.json().workoutExercise.id;
    const set = await app.inject({
      method: 'POST',
      url: '/api/workout-sets',
      headers: { ...authHeader(user), 'x-operation-id': opKey() },
      payload: { workoutExerciseId: weId, weight: 100, reps: 5 },
    });
    const setId = set.json().set.id;

    const edit = await app.inject({
      method: 'PUT',
      url: `/api/workout-sets/${setId}`,
      headers: { ...authHeader(user), 'x-operation-id': opKey() },
      payload: { weight: 102.5, reps: 6 },
    });
    expect(edit.statusCode).toBe(200);
    expect(edit.json().set.weight).toBe(102.5);
    expect(edit.json().set.reps).toBe(6);

    const del = await app.inject({
      method: 'DELETE',
      url: `/api/workout-sets/${setId}`,
      headers: { ...authHeader(user), 'x-operation-id': opKey() },
    });
    expect(del.statusCode).toBe(204);
  });

  it('结束训练 finish', async () => {
    const user = await createUser(app, 'wo-user4');
    const workout = await app.inject({
      method: 'POST',
      url: '/api/workouts',
      headers: { ...authHeader(user), 'x-operation-id': opKey() },
      payload: {},
    });
    const id = workout.json().workout.id;
    expect(workout.json().workout.finishedAt).toBeNull();
    const finish = await app.inject({
      method: 'PUT',
      url: `/api/workouts/${id}/finish`,
      headers: { ...authHeader(user), 'x-operation-id': opKey() },
    });
    expect(finish.statusCode).toBe(200);
    expect(finish.json().workout.finishedAt).not.toBeNull();
  });

  it('时间范围参数校验：超过 366 天返回 400', async () => {
    const user = await createUser(app, 'wo-user5');
    const from = new Date(Date.now() - 400 * 24 * 3600 * 1000).toISOString();
    const to = new Date().toISOString();
    const res = await app.inject({
      method: 'GET',
      url: `/api/workouts?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
      headers: authHeader(user),
    });
    expect(res.statusCode).toBe(400);
  });

  it('单传 to 时默认回溯 366 天窗口，不再返回 400', async () => {
    const user = await createUser(app, 'wo-user6');
    const to = new Date().toISOString();
    const res = await app.inject({
      method: 'GET',
      url: `/api/workouts?to=${encodeURIComponent(to)}`,
      headers: authHeader(user),
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().workouts).toEqual([]);
  });
});
