import { beforeEach, describe, expect, it } from 'vitest';
import { getApp, resetDb, createUser, authHeader, opKey, mcpResponseBody } from './helpers';
import { prisma } from '../src/db';
import { cardioPace } from '@jiansheng/shared';
beforeEach(resetDb);

describe('计时/有氧/组质量：实际隔离数据库', () => {
  it('平板40秒、跑步9.5km75分钟、无距离椭圆机、实际4轮贯通明细/MCP/统计与重放', async () => {
    const app = await getApp(), user = await createUser(app, 'record-a');
    const list: import('@jiansheng/shared').ExerciseDTO[] = (await app.inject({ url: '/api/exercises', headers: authHeader(user) })).json().exercises;
    const plank = list.find(e => e.name === '平板支撑')!, run = list.find(e => e.cardioType === 'running')!, ellipse = list.find(e => e.cardioType === 'elliptical')!;
    expect(plank.recordMode).toBe('timed');
    const at = new Date(Date.now() - 1000).toISOString();
    const operations = [{ kind: 'workout', localId: -1, startedAt: at }, { kind: 'exercise', localId: -2, workoutId: -1, exerciseId: plank.id },
      { kind: 'set', localId: -3, entryId: -2, loadType: 'bodyweight', trainingPurpose: 'resistance', recordType: 'timed', weight: null, reps: null, durationSeconds: 40, setRole: 'work', completedAt: at, supplement: false },
      { kind: 'exercise', localId: -4, workoutId: -1, exerciseId: run.id },
      { kind: 'set', localId: -5, entryId: -4, recordType: 'cardio', weight: null, reps: null, cardioType: 'running', durationSeconds: 4500, distanceMeters: 9500, rpe: 6, notes: '实际跑步', completedAt: at, supplement: false },
      { kind: 'exercise', localId: -6, workoutId: -1, exerciseId: ellipse.id },
      { kind: 'set', localId: -7, entryId: -6, recordType: 'cardio', weight: null, reps: null, cardioType: 'elliptical', durationSeconds: 1800, completedAt: at, supplement: false },
      { kind: 'set', localId: -8, entryId: -4, recordType: 'cardio', weight: null, reps: null, cardioType: 'running', durationSeconds: 720, rounds: 4, workSeconds: 60, recoverySeconds: 120, completedAt: at, supplement: false },
      { kind: 'finish', workoutId: -1, finishedAt: at }];
    const headers = { ...authHeader(user), 'x-operation-id': opKey(), 'x-operation-created-at': String(Date.now()) };
    const submit = () => app.inject({ method: 'POST', url: '/api/workouts/sync', headers, payload: { operations } });
    const res = await submit(); expect(res.statusCode, res.body).toBe(200); expect((await submit()).json()).toEqual(res.json());
    const w = res.json().workouts[0], timed = w.exercises[0].sets[0];
    expect(timed).toMatchObject({ recordType: 'timed', durationSeconds: 40, weight: null, reps: null, setRole: 'work', rir: null });
    expect(await prisma.workoutSet.count()).toBe(4);
    const updated = await app.inject({ method: 'PUT', url: `/api/workout-sets/${timed.id}`, headers: { ...authHeader(user), 'x-operation-id': opKey() }, payload: { durationSeconds: 45 } });
    expect(updated.statusCode, updated.body).toBe(200); expect(updated.json().set.durationSeconds).toBe(45);
    const summary = (await app.inject({ url: '/api/statistics/overview?days=30&timeZone=Asia/Shanghai', headers: authHeader(user) })).json();
    expect(summary.totals).toMatchObject({ workoutCount: 1, setCount: 1, volume: 0 });
    expect(summary.activity).toMatchObject({ staticSeconds: 45, cardioCount: 3, cardioSeconds: 7020, workSets: 1 });
    expect(summary.activity.cardio.find((e: { type: string }) => e.type === 'running').distanceMeters).toBe(9500);
    expect(summary.activity.cardio.find((e: { type: string }) => e.type === 'elliptical').distanceMeters).toBeNull();
    expect(cardioPace(w.exercises[1].sets[0])).toContain('7分54秒/公里'); expect(cardioPace(w.exercises[2].sets[0])).toBeNull();
    const token = (await app.inject({ method: 'POST', url: '/api/mcp-token', headers: authHeader(user) })).json().token;
    const result = mcpResponseBody(await app.inject({ method: 'POST', url: '/mcp', headers: { authorization: `Bearer ${token}`, accept: 'application/json, text/event-stream' },
      payload: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'jianlian_get_workout', arguments: { workoutId: w.id, includeSetMetadata: true } } } })).result;
    expect(result.isError).not.toBe(true); const data = result.structuredContent as any;
    expect(data.workout.exercises[0].sets[0].durationSeconds).toBe(45); expect(data.workout.exercises[1].sets[0]).toMatchObject({ distanceMeters: 9500, durationSeconds: 4500 });
    const tools = mcpResponseBody(await app.inject({ method: 'POST', url: '/mcp', headers: { authorization: `Bearer ${token}`, accept: 'application/json, text/event-stream' }, payload: { jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} } })).result.tools;
    expect(tools).toHaveLength(13); expect(JSON.stringify(tools.find((t: {name: string}) => t.name === 'jianlian_get_workout').outputSchema)).toContain('durationSeconds');
    const today = new Date(Date.now() + 8 * 3600000).toISOString().slice(0,10), tomorrow = new Date(Date.parse(today) + 86400000).toISOString().slice(0,10);
    for (const [name, args] of [
      ['jianlian_get_day_training', { date: today, timeZone: 'Asia/Shanghai' }],
      ['jianlian_list_workouts', { fromDate: today, toDate: tomorrow, timeZone: 'Asia/Shanghai' }],
      ['jianlian_get_exercise_progress', { exerciseId: plank.id, timeZone: 'Asia/Shanghai' }],
      ['jianlian_get_training_summary', { fromDate: today, toDate: tomorrow, timeZone: 'Asia/Shanghai' }],
    ] as const) {
      const output = mcpResponseBody(await app.inject({ method: 'POST', url: '/mcp', headers: { authorization: `Bearer ${token}`, accept: 'application/json, text/event-stream' }, payload: { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name, arguments: args } } })).result;
      expect(output.isError, JSON.stringify(output)).not.toBe(true);
      if(name==='jianlian_get_training_summary') expect(output.structuredContent.activity).toMatchObject({ cardioCount: 3, staticSeconds: 45 });
    }
    const stat = (await app.inject({ url: `/api/statistics/exercises/${plank.id}?range=30d&timeZone=Asia/Shanghai`, headers: authHeader(user) })).json();
    expect(stat.metric.maxReps).toEqual([]); expect(stat.metric.durationSeconds[0].value).toBe(45);
    const from = new Date(Date.now() - 86400000).toISOString(), to = new Date(Date.now() + 86400000).toISOString();
    const history = (await app.inject({ url: `/api/workouts/history?${new URLSearchParams({ from, to })}`, headers: authHeader(user) })).json().workouts;
    expect(history[0].setCount).toBe(1); expect(history[0].exerciseSummaries.reduce((n: number, row: { cardioCount: number }) => n + row.cardioCount, 0)).toBe(3);
    const trained = (await app.inject({ url: '/api/statistics/trained-exercises', headers: authHeader(user) })).json().exercises;
    expect(trained.find((e: {exerciseId: number}) => e.exerciseId === plank.id).latest.sets[0]).toMatchObject({ recordType: 'timed', durationSeconds: 45, reps: null });
  });
  it('自定义方式与类型显式保存，省略非适用值归null，改目录不重解释历史/距离', async () => {
    const app = await getApp(), a = await createUser(app, 'record-custom');
    const h = () => ({ ...authHeader(a), 'x-operation-id': opKey() });
    const created = await app.inject({ method: 'POST', url: '/api/exercises', headers: h(), payload: { name: '我的有氧', category: '其他', recordMode: 'cardio', cardioType: 'running' } });
    expect(created.statusCode).toBe(201); const ex = created.json().exercise;
    const w = await prisma.workout.create({ data: { userId: a.id, exercises: { create: { exerciseId: ex.id, order: 1 } } }, include: { exercises: true } });
    const url = '/api/workout-sets';
    const run = await app.inject({ method: 'POST', url, headers: h(), payload: { workoutExerciseId: w.exercises[0]!.id, recordType: 'cardio', cardioType: 'running', durationSeconds: 4500, distanceMeters: 9500 } });
    expect(run.statusCode, run.body).toBe(201); expect(run.json().set).toMatchObject({ weight: null, reps: null });
    expect((await app.inject({ method: 'PUT', url: `/api/exercises/${ex.id}`, headers: h(), payload: { recordMode: 'cardio', cardioType: 'cycling' } })).statusCode).toBe(200);
    expect((await app.inject({ method: 'POST', url, headers: h(), payload: { workoutExerciseId: w.exercises[0]!.id, recordType: 'cardio', cardioType: 'cycling', durationSeconds: 3600, distanceMeters: 20000 } })).statusCode).toBe(201);
    const stat = (await app.inject({ url: `/api/statistics/exercises/${ex.id}?range=30d&timeZone=Asia/Shanghai`, headers: authHeader(a) })).json();
    expect(stat.cardioDistances).toHaveLength(2); expect(stat.metric.distanceMeters).toEqual([]);
    expect(stat.cardioDistances.map((r: { cardioType: string; value: number }) => [r.cardioType, r.value])).toEqual([['cycling',20000],['running',9500]]);
  });
  it('旧次数保持未标注，热身/工作/RIR0独立保存和编辑，容量不排除原始总量', async () => {
    const app = await getApp(), user = await createUser(app, 'record-quality');
    const exercise = await prisma.exercise.findFirstOrThrow({ where: { name: '深蹲', isSystem: true } });
    const at = new Date().toISOString(); const operations = [{ kind: 'workout', localId: -1, startedAt: at }, { kind: 'exercise', localId: -2, workoutId: -1, exerciseId: exercise.id },
      ...[{}, { setRole: 'warmup' }, { setRole: 'work', rir: 0 }].map((quality, i) => ({ kind: 'set', localId: -3 - i, entryId: -2, loadType: 'external', trainingPurpose: 'resistance', weight: 40, reps: 8, completedAt: at, supplement: false, ...quality }))];
    const res = await app.inject({ method: 'POST', url: '/api/workouts/sync', headers: { ...authHeader(user), 'x-operation-id': opKey(), 'x-operation-created-at': String(Date.now()) }, payload: { operations } });
    expect(res.statusCode, res.body).toBe(200); const sets = res.json().workouts[0].exercises[0].sets;
    expect(sets[0]).toMatchObject({ recordType: 'reps', setRole: null, rir: null }); expect(sets[2].rir).toBe(0);
    const stats = (await app.inject({ url: '/api/statistics/overview?days=30&timeZone=Asia/Shanghai', headers: authHeader(user) })).json();
    expect(stats.totals).toMatchObject({ setCount: 3, volume: 960 }); expect(stats.activity).toMatchObject({ workSets: 1, warmupSets: 1, unmarkedSets: 1 });
    expect((await app.inject({ method: 'PUT', url: `/api/workout-sets/${sets[2].id}`, headers: { ...authHeader(user), 'x-operation-id': opKey() }, payload: { rir: 2 } })).json().set.rir).toBe(2);
  });
  it('静态后一天零工作组仍有趋势点，距离来源只含贡献距离的训练', async () => {
    const app = await getApp(), a = await createUser(app, 'record-stat-zero');
    const ex = await prisma.exercise.findFirstOrThrow({ where: { name: '平板支撑', isSystem: true } });
    const today = new Date().toISOString().slice(0, 10), base = Date.parse(`${today}T01:00:00Z`) - 3 * 86400000;
    const add = async (at: number, data: object) => prisma.workout.create({ data: { userId: a.id, startedAt: new Date(at), exercises: { create: { exerciseId: ex.id, order: 1, sets: { create: { trainingPurpose: 'resistance', weight: null, reps: null, recordType: 'timed', durationSeconds: 40, completedAt: new Date(at), setNumber: 1, ...data } } } } } });
    const work = await add(base, { setRole: 'work' }), warmup = await add(base + 86400000, { setRole: 'warmup' });
    const cardio = await add(base + 86400000 + 1000, { recordType: 'cardio', trainingPurpose: 'cardio', cardioType: 'running', distanceMeters: 1000 });
    const res = (await app.inject({ url: `/api/statistics/exercises/${ex.id}?range=30d&timeZone=Asia/Shanghai`, headers: authHeader(a) })).json();
    expect(res.metric.workSets.map((p: {value: number}) => p.value)).toEqual([1, 0]);
    expect(res.metric.workSets[1].workouts.map((w: {id: number}) => w.id)).toEqual([warmup.id]);
    expect(res.metric.distanceMeters[0].workouts.map((w: {id: number}) => w.id)).toEqual([cardio.id]); expect(work.id).not.toBe(cardio.id);
  });
  it('错误类型/非适用字段/间歇伪造完成量回滚，其他账号不能读改', async () => {
    const app = await getApp(), a = await createUser(app, 'record-isolate-a'), b = await createUser(app, 'record-isolate-b');
    const ex = await prisma.exercise.findFirstOrThrow({ where: { name: '平板支撑', isSystem: true } });
    const w = await prisma.workout.create({ data: { userId: a.id, exercises: { create: { exerciseId: ex.id, order: 1 } } }, include: { exercises: true } });
    const valid = { recordType: 'timed', weight: null, reps: null, durationSeconds: 40 };
    for (const patch of [{ reps: 40 }, { rir: 2 }, { durationSeconds: null }, { durationSeconds: '40' }, { durationMs: 40000 }, { durationUnit: 'minutes' }, { recordType: 'cardio', cardioType: 'running', rounds: 4, workSeconds: 60, recoverySeconds: 120 }]) {
      const res = await app.inject({ method: 'POST', url: '/api/workout-sets', headers: { ...authHeader(a), 'x-operation-id': opKey() }, payload: { workoutExerciseId: w.exercises[0]!.id, ...valid, ...patch } }); expect(res.statusCode).toBe(400);
    }
    expect(await prisma.workoutSet.count()).toBe(0);
    const created = await app.inject({ method: 'POST', url: '/api/workout-sets', headers: { ...authHeader(a), 'x-operation-id': opKey() }, payload: { workoutExerciseId: w.exercises[0]!.id, ...valid } });
    expect(created.statusCode).toBe(201);
    const invalidEdit = await app.inject({ method: 'PUT', url: `/api/workout-sets/${created.json().set.id}`, headers: { ...authHeader(a), 'x-operation-id': opKey() }, payload: { durationMinutes: 2, setRole: 'work' } });
    expect(invalidEdit.statusCode).toBe(400); expect((await prisma.workoutSet.findUniqueOrThrow({ where: { id: created.json().set.id } })).setRole).toBeNull();
    expect((await app.inject({ url: `/api/workouts/${w.id}`, headers: authHeader(b) })).statusCode).toBe(404);
  });
});
