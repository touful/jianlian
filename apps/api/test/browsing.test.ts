import { beforeEach, describe, expect, it } from 'vitest';
import { getApp, resetDb, createUser, authHeader, opKey } from './helpers';
import { prisma } from '../src/db';
import { seedExercises, SYSTEM_EXERCISES } from '../prisma/seed-data';
import { previousMaxAverages } from '../src/modules/workouts/history';

beforeEach(resetDb);
describe('月度历史与统计动作目录', () => {
  it('历史按半开时间范围返回摘要、包含空训练且不泄露其他账号', async () => {
    const app = await getApp(); const a = await createUser(app, 'browse-a'); const b = await createUser(app, 'browse-b');
    const exercise = await prisma.exercise.findFirstOrThrow({ where: { isSystem: true } });
    const start = new Date('2025-01-01T00:00:00Z'); const end = new Date('2025-02-01T00:00:00Z');
    const workout = await prisma.workout.create({ data: { userId: a.id, startedAt: start, exercises: { create: { exerciseId: exercise.id, order: 1, sets: { create: { loadType: 'external', trainingPurpose: 'resistance', weight: 20, reps: 10, setNumber: 1 } } } } } });
    await prisma.workout.createMany({ data: [{ userId: a.id, startedAt: end }, { userId: b.id, startedAt: start }] });
    const emptyWorkout = await prisma.workout.create({ data: { userId: a.id, startedAt: new Date('2025-01-02T00:00:00Z'), exercises: { create: { exerciseId: exercise.id, order: 1 } } } });
    const url = `/api/workouts/history?from=${start.toISOString()}&to=${end.toISOString()}`;
    expect((await app.inject({ method: 'GET', url })).statusCode).toBe(401);
    const response = await app.inject({ method: 'GET', url, headers: authHeader(a) });
    expect(response.statusCode).toBe(200);
    const body = response.json(); expect(body.workouts).toHaveLength(2);
    expect(body.workouts.find((row: { id: number }) => row.id === workout.id)).toMatchObject({ setCount: 1, exerciseCount: 1, exerciseNames: [exercise.name], exerciseSummaries: [{ setCount: 1, maxWeight: 20 }] });
    expect(body.workouts.find((row: { id: number }) => row.id === emptyWorkout.id)).toMatchObject({ setCount: 0, exerciseCount: 1, exerciseSummaries: [{ setCount: 0, maxWeight: null, previousMaxAverage: 20 }] });
    expect(body.workouts[0]).not.toHaveProperty('exercises');
    expect(body.latestStartedAt).toBe(end.toISOString());
    expect((await app.inject({ method: 'GET', url: '/api/workouts/history?from=2025-02-01T00:00:00Z&to=2025-01-01T00:00:00Z', headers: authHeader(a) })).statusCode).toBe(400);
  });
  it('历史均值只取此前三次有效训练，跨年、重复条目、少样本及账号隔离', async () => {
    const app = await getApp(); const a = await createUser(app, 'average-a'); const b = await createUser(app, 'average-b');
    const exercise = await prisma.exercise.findFirstOrThrow({ where: { isSystem: true } });
    const sameName = await prisma.exercise.create({ data: { name: exercise.name, category: '胸', userId: a.id } });
    async function training(userId: number, date: string, weights: number[][], exerciseId = exercise.id) {
      return prisma.workout.create({ data: { userId, startedAt: new Date(date), exercises: { create: weights.map((sets, index) => ({
        exerciseId, order: index + 1, sets: { create: sets.map((weight, i) => ({ loadType: 'external', trainingPurpose: 'resistance', weight, reps: 8, setNumber: i + 1 })) },
      })) } } });
    }
    // 最大值分别为 100、60、65、60；同次重复动作取一个最大值，不按组平均。
    const first = await training(a.id, '2024-11-01T10:00:00Z', [[100]]);
    const second = await training(a.id, '2024-12-01T10:00:00Z', [[20, 60]]);
    const third = await training(a.id, '2024-12-02T10:00:00Z', [[30], [65]]);
    await training(a.id, '2024-12-02T18:00:00Z', [[60]]);
    await training(a.id, '2024-12-30T10:00:00Z', [[]]); // 空记录不挤占样本。
    await training(b.id, '2024-12-31T10:00:00Z', [[999]]);
    await training(a.id, '2024-12-31T10:00:00Z', [[888]], sameName.id);
    const sameTimeBefore = await training(a.id, '2025-01-01T10:00:00Z', [[300]]);
    const current = await training(a.id, '2025-01-01T10:00:00Z', [[500]]);
    const sameTimeAfter = await training(a.id, '2025-01-01T10:00:00Z', [[700]]);
    const emptyCurrent = await training(a.id, '2025-01-01T10:00:00Z', [[], []]); // 零组和重复条目仍有参考。
    const future = await training(a.id, '2025-01-02T10:00:00Z', [[900]]); // 不混入未来。
    async function summaries(from: string, to: string) {
      const response = await app.inject({ method: 'GET', url: `/api/workouts/history?from=${from}&to=${to}`, headers: authHeader(a) });
      expect(response.statusCode).toBe(200);
      return response.json().workouts as Array<{ id: number; exerciseSummaries: Array<{ previousMaxAverage: number | null; setCount: number; maxWeight: number | null }> }>;
    }
    const january = await summaries('2025-01-01T00:00:00Z', '2025-02-01T00:00:00Z');
    // 两侧 ID 的同时间训练均不能混入，不能只测试最小 ID 恰好正确的情况。
    for (const target of [sameTimeBefore, current, sameTimeAfter, emptyCurrent]) {
      for (const summary of january.find(w => w.id === target.id)!.exerciseSummaries) {
        expect(summary.previousMaxAverage).toBeCloseTo(61.6666667);
      }
    }
    expect(january.find(w => w.id === emptyCurrent.id)!.exerciseSummaries).toHaveLength(2);
    expect(january.find(w => w.id === emptyCurrent.id)!.exerciseSummaries[0]).toMatchObject({ setCount: 0, maxWeight: null });
    // 同时间的历史训练分别计次；跨过边界后按 ID 倒序稳定选最近三次。
    expect(january.find(w => w.id === future.id)!.exerciseSummaries[0]!.previousMaxAverage).toBe(500);
    const december = await summaries('2024-12-01T00:00:00Z', '2025-01-01T00:00:00Z');
    expect(december.find(w => w.id === second.id)!.exerciseSummaries[0]!.previousMaxAverage).toBe(100);
    expect(december.find(w => w.id === third.id)!.exerciseSummaries.map(e => e.previousMaxAverage)).toEqual([80, 80]);
    const november = await summaries('2024-11-01T00:00:00Z', '2024-12-01T00:00:00Z');
    expect(november.find(w => w.id === first.id)!.exerciseSummaries[0]!.previousMaxAverage).toBeNull();
    const zero = await training(a.id, '2025-02-01T00:00:00Z', [[0]], sameName.id);
    const afterZero = await training(a.id, '2025-02-02T00:00:00Z', [[5]], sameName.id);
    // 同名动作的两个历史样本是 888 和 0，不与系统动作混合；0 不是缺失值。
    const february = await summaries('2025-02-01T00:00:00Z', '2025-03-01T00:00:00Z');
    expect(february.find(w => w.id === zero.id)!.exerciseSummaries[0]!.previousMaxAverage).toBe(888);
    expect(february.find(w => w.id === afterZero.id)!.exerciseSummaries[0]!.previousMaxAverage).toBe(444);
    expect(february.find(w => w.id === zero.id)!.exerciseSummaries[0]).toMatchObject({ setCount: 1, maxWeight: 0 });
    expect(await summaries('2023-01-01T00:00:00Z', '2023-02-01T00:00:00Z')).toEqual([]);
  });
  it('均值目标列表本身也按用户隔离，零组无历史返回 null', async () => {
    const app = await getApp(); const a = await createUser(app, 'target-a'); const b = await createUser(app, 'target-b');
    const exercise = await prisma.exercise.findFirstOrThrow({ where: { isSystem: true } });
    const own = await prisma.workout.create({ data: { userId: a.id, startedAt: new Date('2025-01-01'), exercises: { create: { exerciseId: exercise.id, order: 1 } } } });
    const foreign = await prisma.workout.create({ data: { userId: b.id, startedAt: new Date('2025-01-02'), exercises: { create: { exerciseId: exercise.id, order: 1, sets: { create: { weight: 999, reps: 8, setNumber: 1 } } } } } });
    expect(await previousMaxAverages(prisma, a.id, [own.id, foreign.id])).toEqual(new Map([[`${own.id}:${exercise.id}`, null]]));
    expect(await previousMaxAverages(prisma, a.id, [foreign.id])).toEqual(new Map());
    expect(await previousMaxAverages(prisma, a.id, [])).toEqual(new Map());
  });
  it('练过动作按完成时间排列，排除未完成、已删除及其他用户记录', async () => {
    const app = await getApp(); const a = await createUser(app, 'stats-a'); const b = await createUser(app, 'stats-b');
    const exercises = await prisma.exercise.findMany({ where: { isSystem: true }, take: 3, orderBy: { id: 'asc' } });
    for (const [i, exercise] of exercises.entries()) {
      await prisma.workout.create({ data: { userId: a.id, exercises: { create: { exerciseId: exercise.id, order: 1, ...(i < 2 ? { sets: { create: { weight: 10, reps: 5, setNumber: 1, completedAt: new Date(`2025-01-0${i + 1}T00:00:00Z`) } } } : {}) } } } });
    }
    await prisma.workout.create({ data: { userId: b.id, exercises: { create: { exerciseId: exercises[2]!.id, order: 1, sets: { create: { weight: 10, reps: 5, setNumber: 1 } } } } } });
    const deleted = await prisma.exercise.create({ data: { name: '已隐藏动作', category: '腿', userId: a.id, deletedAt: new Date() } });
    await prisma.workout.create({ data: { userId: a.id, exercises: { create: { exerciseId: deleted.id, order: 1, sets: { create: { weight: 10, reps: 5, setNumber: 1 } } } } } });
    const result = await app.inject({ method: 'GET', url: '/api/statistics/trained-exercises', headers: authHeader(a) });
    expect(result.statusCode).toBe(200);
    expect(result.json().exercises.map((row: { exerciseId: number }) => row.exerciseId)).toEqual([exercises[1]!.id, exercises[0]!.id]);
    expect(result.json().exercises[0].latest).toMatchObject({ sets: [{ weight: 10, reps: 5 }] });
    expect((await app.inject({ method: 'GET', url: '/api/statistics/trained-exercises' })).statusCode).toBe(401);
  });
  it('练过动作附带最近一次训练的各组：按开始时间取最近一次，同次多条目按顺序合并，不混入他人', async () => {
    const app = await getApp(); const a = await createUser(app, 'latest-a'); const b = await createUser(app, 'latest-b');
    const exercise = await prisma.exercise.findFirstOrThrow({ where: { isSystem: true } });
    const training = (userId: number, startedAt: string, entries: number[][]) => prisma.workout.create({ data: { userId, startedAt: new Date(startedAt), exercises: { create: entries.map((weights, index) => ({
      exerciseId: exercise.id, order: index + 1, sets: { create: weights.map((weight, i) => ({ weight, reps: 8 - i, setNumber: i + 1 })) },
    })) } } });
    await training(a.id, '2025-03-01T10:00:00Z', [[60, 65]]);
    const latest = await training(a.id, '2025-03-05T10:00:00Z', [[70], [72.5, 75]]);
    await training(a.id, '2025-03-06T10:00:00Z', [[]]); // 只有空条目的训练不算“上次”。
    await training(b.id, '2025-03-07T10:00:00Z', [[999]]);
    const result = await app.inject({ method: 'GET', url: '/api/statistics/trained-exercises', headers: authHeader(a) });
    expect(result.json().exercises).toEqual([{ exerciseId: exercise.id, workoutCount: 2, lastCompletedAt: expect.any(String), latest: {
      workoutId: latest.id, startedAt: '2025-03-05T10:00:00.000Z', sets: [{ weight: 70, reps: 8 }, { weight: 72.5, reps: 8 }, { weight: 75, reps: 7 }].map(row => ({ ...row, loadType: null, trainingPurpose: null, weightConvention: null, resistanceNote: null, recordType: 'reps', durationSeconds: null, setRole: null, rir: null, cardioType: null, distanceMeters: null, rpe: null, averageHeartRate: null, notes: null, rounds: null, workSeconds: null, recoverySeconds: null, count: null, floors: null })),
    } }]);
  });
  it('频率按本人有组场次计数，删除最后一组后该场退出计数', async () => {
    const app = await getApp(); const user = await createUser(app, 'frequency');
    const exercise = await prisma.exercise.findFirstOrThrow({ where: { isSystem: true } });
    const counts = async () => (await app.inject({ url: '/api/statistics/trained-exercises', headers: authHeader(user) })).json().exercises.map((row: {workoutCount: number}) => row.workoutCount);
    const add = () => prisma.workout.create({ data: { userId: user.id, exercises: { create: { exerciseId: exercise.id, order: 1,
      sets: { create: { recordType: 'timed', durationSeconds: 60, setNumber: 1 } } } } } });
    await add(); const second = await add();
    expect(await counts()).toEqual([2]);
    await prisma.workoutSet.deleteMany({ where: { workoutExercise: { workoutId: second.id } } });
    expect(await counts()).toEqual([1]);
  });
  it('目录升级同名旧动作仍可更新分类，真正改名保留冲突和归属保护', async () => {
    const app = await getApp(); const a = await createUser(app, 'upgrade-a'); const b = await createUser(app, 'upgrade-b');
    // 模拟升级前已存在的自定义记录；seed 不重命名、不合并原 ID。
    const custom = await prisma.exercise.create({ data: { name: '史密斯上斜卧推', category: '胸', userId: a.id } });
    const workout = await prisma.workout.create({ data: { userId: a.id, exercises: { create: { exerciseId: custom.id, order: 1 } } }, include: { exercises: true } });
    await seedExercises(prisma);
    const url = `/api/exercises/${custom.id}`;
    const changed = await app.inject({ method: 'PUT', url, headers: { ...authHeader(a), 'x-operation-id': opKey() }, payload: { name: custom.name, category: '肩' } });
    expect(changed.statusCode).toBe(200);
    expect(changed.json().exercise).toMatchObject({ id: custom.id, name: custom.name, category: '肩', isSystem: false });
    expect((await prisma.workoutExercise.findUniqueOrThrow({ where: { id: workout.exercises[0]!.id } })).exerciseId).toBe(custom.id);
    expect((await app.inject({ method: 'PUT', url, headers: { ...authHeader(a), 'x-operation-id': opKey() }, payload: { name: '卧推' } })).statusCode).toBe(409);
    const other = await prisma.exercise.create({ data: { name: '已有私人动作', category: '胸', userId: a.id } });
    expect((await app.inject({ method: 'PUT', url, headers: { ...authHeader(a), 'x-operation-id': opKey() }, payload: { name: other.name } })).statusCode).toBe(409);
    expect((await app.inject({ method: 'PUT', url, headers: { ...authHeader(b), 'x-operation-id': opKey() }, payload: { name: custom.name, category: '腿' } })).statusCode).toBe(404);
  });
  it('扩展系统目录保持名称唯一、重复 seed 不新增或改变既有 ID', async () => {
    expect(SYSTEM_EXERCISES.length).toBe(317);
    expect(new Set(SYSTEM_EXERCISES.map(e => e.name)).size).toBe(SYSTEM_EXERCISES.length);
    const before = await prisma.exercise.findMany({ where: { isSystem: true }, select: { id: true, name: true }, orderBy: { id: 'asc' } });
    expect(await seedExercises(prisma)).toBe(0);
    expect(await prisma.exercise.findMany({ where: { isSystem: true }, select: { id: true, name: true }, orderBy: { id: 'asc' } })).toEqual(before);
  });
});
