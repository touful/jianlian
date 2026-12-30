import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { getApp, resetDb, createUser, authHeader, opKey, type TestUser } from './helpers';

let app: FastifyInstance;

beforeAll(async () => {
  app = await getApp();
  await resetDb();
});

afterAll(async () => {
  await resetDb();
});

async function getSystemExercise(name: string): Promise<{ id: number }> {
  const res = await app.inject({
    method: 'GET',
    url: '/api/exercises',
    headers: authHeader(await createUser(app, 'tmp-lookup')),
  });
  const list = res.json().exercises as Array<{ id: number; name: string }>;
  const found = list.find((e) => e.name === name);
  if (!found) throw new Error(`未找到系统动作: ${name}`);
  return found;
}

describe('动作库 GET /api/exercises', () => {
  it('包含 29 个系统动作（卧推、深蹲等）', async () => {
    const user = await createUser(app, 'ex-user1');
    const res = await app.inject({
      method: 'GET',
      url: '/api/exercises',
      headers: authHeader(user),
    });
    expect(res.statusCode).toBe(200);
    const list = res.json().exercises as Array<{ name: string; isSystem: boolean }>;
    expect(list.length).toBeGreaterThanOrEqual(29);
    expect(list.some((e) => e.name === '卧推' && e.isSystem)).toBe(true);
    expect(list.some((e) => e.name === '深蹲' && e.isSystem)).toBe(true);
    expect(list.some((e) => e.name === '平板支撑' && e.isSystem)).toBe(true);
  });

  it('未登录返回 401', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/exercises' });
    expect(res.statusCode).toBe(401);
  });
});

describe('自定义动作 POST /api/exercises', () => {
  it('创建成功且立即出现在动作库', async () => {
    const user = await createUser(app, 'ex-user2');
    const create = await app.inject({
      method: 'POST',
      url: '/api/exercises',
      headers: { ...authHeader(user), 'x-operation-id': opKey() },
      payload: { name: '自定义测试卧推', category: '胸' },
    });
    expect(create.statusCode).toBe(201);
    expect(create.json().exercise.isSystem).toBe(false);

    const list = await app.inject({
      method: 'GET',
      url: '/api/exercises',
      headers: authHeader(user),
    });
    const names = (list.json().exercises as Array<{ name: string }>).map((e) => e.name);
    expect(names).toContain('自定义测试卧推');
  });

  it('与其他用户动作同名允许（各自可见域独立）', async () => {
    const userA = await createUser(app, 'ex-user3a');
    const userB = await createUser(app, 'ex-user3b');
    const a = await app.inject({
      method: 'POST',
      url: '/api/exercises',
      headers: { ...authHeader(userA), 'x-operation-id': opKey() },
      payload: { name: '我的专属动作', category: '其他' },
    });
    expect(a.statusCode).toBe(201);
    const b = await app.inject({
      method: 'POST',
      url: '/api/exercises',
      headers: { ...authHeader(userB), 'x-operation-id': opKey() },
      payload: { name: '我的专属动作', category: '其他' },
    });
    expect(b.statusCode).toBe(201);
  });

  it('与系统动作同名返回 409；非法分类返回 400', async () => {
    const user = await createUser(app, 'ex-user4');
    const dup = await app.inject({
      method: 'POST',
      url: '/api/exercises',
      headers: { ...authHeader(user), 'x-operation-id': opKey() },
      payload: { name: '卧推', category: '胸' },
    });
    expect(dup.statusCode).toBe(409);

    const badCategory = await app.inject({
      method: 'POST',
      url: '/api/exercises',
      headers: { ...authHeader(user), 'x-operation-id': opKey() },
      payload: { name: '神奇动作', category: '不存在的分类' },
    });
    expect(badCategory.statusCode).toBe(400);
  });
});

describe('编辑/删除 PUT DELETE /api/exercises/:id', () => {
  it('编辑自己的自定义动作成功；系统动作不可编辑（404）', async () => {
    const user = await createUser(app, 'ex-user5');
    const created = await app.inject({
      method: 'POST',
      url: '/api/exercises',
      headers: { ...authHeader(user), 'x-operation-id': opKey() },
      payload: { name: '编辑前动作', category: '背' },
    });
    const id = created.json().exercise.id;

    const edit = await app.inject({
      method: 'PUT',
      url: `/api/exercises/${id}`,
      headers: { ...authHeader(user), 'x-operation-id': opKey() },
      payload: { name: '编辑后动作', category: '肩' },
    });
    expect(edit.statusCode).toBe(200);
    expect(edit.json().exercise.name).toBe('编辑后动作');
    expect(edit.json().exercise.category).toBe('肩');

    const bench = await getSystemExercise('卧推');
    const editSystem = await app.inject({
      method: 'PUT',
      url: `/api/exercises/${bench.id}`,
      headers: { ...authHeader(user), 'x-operation-id': opKey() },
      payload: { name: '改名卧推' },
    });
    expect(editSystem.statusCode).toBe(404);
  });

  it('无历史的自定义动作直接删除；有历史的软删除（历史记录保留）', async () => {
    const user = await createUser(app, 'ex-user6');
    // 1) 无历史 → 硬删除
    const noHistory = await app.inject({
      method: 'POST',
      url: '/api/exercises',
      headers: { ...authHeader(user), 'x-operation-id': opKey() },
      payload: { name: '无历史动作', category: '其他' },
    });
    const noHistoryId = noHistory.json().exercise.id;
    const del1 = await app.inject({
      method: 'DELETE',
      url: `/api/exercises/${noHistoryId}`,
      headers: { ...authHeader(user), 'x-operation-id': opKey() },
    });
    expect(del1.statusCode).toBe(200);
    expect(del1.json().softDeleted).toBe(false);

    // 2) 有历史 → 软删除
    const withHistory = await app.inject({
      method: 'POST',
      url: '/api/exercises',
      headers: { ...authHeader(user), 'x-operation-id': opKey() },
      payload: { name: '有历史动作', category: '其他' },
    });
    const exerciseId = withHistory.json().exercise.id;

    const workout = await app.inject({
      method: 'POST',
      url: '/api/workouts',
      headers: { ...authHeader(user), 'x-operation-id': opKey() },
      payload: {},
    });
    const workoutId = workout.json().workout.id;
    const we = await app.inject({
      method: 'POST',
      url: '/api/workout-exercises',
      headers: { ...authHeader(user), 'x-operation-id': opKey() },
      payload: { workoutId, exerciseId },
    });
    await app.inject({
      method: 'POST',
      url: '/api/workout-sets',
      headers: { ...authHeader(user), 'x-operation-id': opKey() },
      payload: { workoutExerciseId: we.json().workoutExercise.id, weight: 50, reps: 8 },
    });

    const del2 = await app.inject({
      method: 'DELETE',
      url: `/api/exercises/${exerciseId}`,
      headers: { ...authHeader(user), 'x-operation-id': opKey() },
    });
    expect(del2.statusCode).toBe(200);
    expect(del2.json().softDeleted).toBe(true);

    // 动作从动作库消失，但训练记录仍展示该动作名称
    const list = await app.inject({
      method: 'GET',
      url: '/api/exercises',
      headers: authHeader(user),
    });
    const names = (list.json().exercises as Array<{ name: string }>).map((e) => e.name);
    expect(names).not.toContain('有历史动作');

    const history = await app.inject({
      method: 'GET',
      url: `/api/workouts/${workoutId}`,
      headers: authHeader(user),
    });
    const exNames = (history.json().workout.exercises as Array<{ exercise: { name: string } }>).map(
      (e) => e.exercise.name,
    );
    expect(exNames).toContain('有历史动作');
  });
});

describe('动作级组间休息时长 restSeconds', () => {
  /** 以指定用户视角查询动作库并返回指定名称的动作 */
  async function findExercise(user: TestUser, name: string) {
    const res = await app.inject({
      method: 'GET',
      url: '/api/exercises',
      headers: authHeader(user),
    });
    const found = (
      res.json().exercises as Array<{ id: number; name: string; restSeconds: number | null }>
    ).find((e) => e.name === name);
    if (!found) throw new Error(`未找到动作: ${name}`);
    return found;
  }

  it('系统动作可设置/清除 restSeconds，列表接口回显覆盖值', async () => {
    const user = await createUser(app, 'rest-user1');
    const squat = await findExercise(user, '深蹲');
    expect(squat.restSeconds).toBeNull();

    const set1 = await app.inject({
      method: 'PUT',
      url: `/api/exercises/${squat.id}`,
      headers: { ...authHeader(user), 'x-operation-id': opKey() },
      payload: { restSeconds: 120 },
    });
    expect(set1.statusCode).toBe(200);
    expect(set1.json().exercise.restSeconds).toBe(120);

    const again = await findExercise(user, '深蹲');
    expect(again.restSeconds).toBe(120);

    const clear = await app.inject({
      method: 'PUT',
      url: `/api/exercises/${squat.id}`,
      headers: { ...authHeader(user), 'x-operation-id': opKey() },
      payload: { restSeconds: null },
    });
    expect(clear.statusCode).toBe(200);
    expect(clear.json().exercise.restSeconds).toBeNull();
  });

  it('覆盖值按用户隔离：用户 A 的设置对用户 B 不可见', async () => {
    const userA = await createUser(app, 'rest-user2a');
    const userB = await createUser(app, 'rest-user2b');
    const squatA = await findExercise(userA, '深蹲');

    await app.inject({
      method: 'PUT',
      url: `/api/exercises/${squatA.id}`,
      headers: { ...authHeader(userA), 'x-operation-id': opKey() },
      payload: { restSeconds: 150 },
    });

    const squatB = await findExercise(userB, '深蹲');
    expect(squatB.restSeconds).toBeNull();
    expect(squatB.id).toBe(squatA.id); // 同一共享行，覆盖互不影响
  });

  it('重命名系统动作仍 404（restSeconds 不放开改名权限）', async () => {
    const user = await createUser(app, 'rest-user3');
    const bench = await findExercise(user, '卧推');
    const res = await app.inject({
      method: 'PUT',
      url: `/api/exercises/${bench.id}`,
      headers: { ...authHeader(user), 'x-operation-id': opKey() },
      payload: { name: '改名卧推', restSeconds: 90 },
    });
    expect(res.statusCode).toBe(404);
  });

  it('越界 restSeconds 返回 400', async () => {
    const user = await createUser(app, 'rest-user4');
    const squat = await findExercise(user, '深蹲');
    const tooLow = await app.inject({
      method: 'PUT',
      url: `/api/exercises/${squat.id}`,
      headers: { ...authHeader(user), 'x-operation-id': opKey() },
      payload: { restSeconds: 5 },
    });
    expect(tooLow.statusCode).toBe(400);

    const tooHigh = await app.inject({
      method: 'PUT',
      url: `/api/exercises/${squat.id}`,
      headers: { ...authHeader(user), 'x-operation-id': opKey() },
      payload: { restSeconds: 601 },
    });
    expect(tooHigh.statusCode).toBe(400);
  });
});
