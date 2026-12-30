import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { getApp, resetDb, createUser, authHeader } from './helpers';
import { prisma } from '../src/db';
import { Temporal } from '@js-temporal/polyfill';

let app: FastifyInstance;

beforeAll(async () => {
  app = await getApp();
  await resetDb();
});

afterAll(async () => {
  await resetDb();
});

async function findExerciseId(name: string): Promise<number> {
  const row = await prisma.exercise.findFirstOrThrow({ where: { name } });
  return row.id;
}

/** 直接插库造历史数据（精确控制 completedAt 日期） */
async function seedHistory(
  userId: number,
  exerciseId: number,
  daysAgo: number,
  sets: Array<{ weight: number; reps: number }>,
): Promise<void> {
  const completedAt = new Date(Date.now() - daysAgo * 24 * 3600 * 1000);
  const workout = await prisma.workout.create({
    data: { userId, startedAt: completedAt, finishedAt: completedAt },
  });
  const we = await prisma.workoutExercise.create({
    data: { workoutId: workout.id, exerciseId, order: 1 },
  });
  let setNumber = 1;
  for (const s of sets) {
    await prisma.workoutSet.create({
      data: {
        workoutExerciseId: we.id,
        loadType: 'external', trainingPurpose: 'resistance', weight: s.weight,
        reps: s.reps,
        setNumber: setNumber++,
        completedAt,
      },
    });
  }
}

describe('统计 GET /api/statistics/exercises/:exerciseId', () => {
  it('跨午夜和跨月份统计关联真实训练，去重且不包含其他用户的训练', async () => {
    const user = await createUser(app, 'stat-link-a');
    const other = await createUser(app, 'stat-link-b');
    const exerciseId = await findExerciseId('卧推');
    const completedAt = new Date('2025-09-30T16:01:00.000Z'); // UTC+8 的 10 月 1 日
    async function createLinked(userId: number, startedAt: string, weights: number[]) {
      return prisma.workout.create({ data: { userId, startedAt: new Date(startedAt), exercises: { create: {
        exerciseId, order: 1, sets: { create: weights.map((weight, index) => ({ loadType: 'external', trainingPurpose: 'resistance', weight, reps: 8, setNumber: index + 1, completedAt })) },
      } } } });
    }
    const overnight = await createLinked(user.id, '2025-09-30T15:59:00.000Z', [20, 25]);
    const second = await createLinked(user.id, '2025-09-30T16:00:00.000Z', [30]);
    await createLinked(other.id, '2025-09-30T15:58:00.000Z', [999]);
    const response = await app.inject({ method: 'GET', url: `/api/statistics/exercises/${exerciseId}?range=all&timeZone=Asia/Shanghai`, headers: authHeader(user) });
    expect(response.statusCode).toBe(200);
    for (const metric of ['maxWeight', 'maxReps', 'volume']) {
      const points = response.json().metric[metric];
      expect(points).toHaveLength(1);
      expect(points[0]).toMatchObject({ date: '2025-10-01', workouts: [
        { id: overnight.id, startedAt: overnight.startedAt.toISOString() },
        { id: second.id, startedAt: second.startedAt.toISOString() },
      ] });
      expect(points[0].workouts).toHaveLength(2);
    }
    expect(response.json().metric.maxWeight[0].value).toBe(30);
    const detail = await app.inject({ method: 'GET', url: `/api/workouts/${overnight.id}`, headers: authHeader(user) });
    expect(detail.statusCode).toBe(200);
    expect(detail.json().workout.startedAt).toBe('2025-09-30T15:59:00.000Z');
  });

  it('maxWeight / maxReps / volume 计算正确', async () => {
    const user = await createUser(app, 'stat-user1');
    const benchId = await findExerciseId('卧推');

    // 10 天前：80x10 / 80x9 / 75x10 → maxWeight 80，maxReps 10，volume 800+720+750=2270
    await seedHistory(user.id, benchId, 10, [
      { weight: 80, reps: 10 },
      { weight: 80, reps: 9 },
      { weight: 75, reps: 10 },
    ]);
    // 5 天前：82.5x8 → maxWeight 82.5，volume 660
    await seedHistory(user.id, benchId, 5, [{ weight: 82.5, reps: 8 }]);

    const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const res = await app.inject({
      method: 'GET',
      url: `/api/statistics/exercises/${benchId}?range=90d&timeZone=${timeZone}`,
      headers: authHeader(user),
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.exercise.name).toBe('卧推');
    expect(body.metric.maxWeight).toHaveLength(2);
    expect(body.metric.maxReps).toHaveLength(2);
    expect(body.metric.volume).toHaveLength(2);

    const sortedVolume = [...body.metric.volume].sort((a: { date: string }, b: { date: string }) =>
      a.date.localeCompare(b.date),
    );
    expect(sortedVolume[0].value).toBe(2270);
    expect(sortedVolume[1].value).toBe(660);
    const sortedMaxWeight = [...body.metric.maxWeight].sort(
      (a: { date: string }, b: { date: string }) => a.date.localeCompare(b.date),
    );
    expect(sortedMaxWeight[0].value).toBe(80);
    expect(sortedMaxWeight[1].value).toBe(82.5);
  });

  it('range=7d 不含 10 天前的数据；range=all 全部包含', async () => {
    const user = await createUser(app, 'stat-user2');
    const squatId = await findExerciseId('深蹲');
    await seedHistory(user.id, squatId, 10, [{ weight: 100, reps: 5 }]);
    await seedHistory(user.id, squatId, 3, [{ weight: 105, reps: 5 }]);

    const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const week = await app.inject({
      method: 'GET',
      url: `/api/statistics/exercises/${squatId}?range=7d&timeZone=${timeZone}`,
      headers: authHeader(user),
    });
    expect(week.json().metric.volume).toHaveLength(1);

    const all = await app.inject({
      method: 'GET',
      url: `/api/statistics/exercises/${squatId}?range=all&timeZone=${timeZone}`,
      headers: authHeader(user),
    });
    expect(all.json().metric.volume).toHaveLength(2);
  });

  it('range=7d 按本地日历日：包含 6 天前零点之后，排除其前一分钟', async () => {
    const user = await createUser(app, 'stat-user-local-days');
    const squatId = await findExerciseId('深蹲');
    const timeZone = 'Asia/Shanghai';
    const day = 24 * 3600 * 1000;
    const localNow = Date.now() + 480 * 60_000;
    const firstDayStart = localNow - (localNow % day) - 6 * day - 480 * 60_000;
    for (const [at, weight] of [[firstDayStart - 60_000, 100], [firstDayStart + 60_000, 105]] as const) {
      const completedAt = new Date(at);
      await prisma.workout.create({ data: { userId: user.id, startedAt: completedAt, finishedAt: completedAt, exercises: { create: {
        exerciseId: squatId, order: 1, sets: { create: [{ loadType: 'external', trainingPurpose: 'resistance', weight, reps: 5, setNumber: 1, completedAt }] },
      } } } });
    }
    const week = await app.inject({ method: 'GET', url: `/api/statistics/exercises/${squatId}?range=7d&timeZone=${timeZone}`, headers: authHeader(user) });
    expect(week.json().metric.maxWeight.map((point: { value: number }) => point.value)).toEqual([105]);
  });

  it.each([
    { label: '秋季回拨', today: '2026-11-07', before: '2026-11-01T03:59:00Z', first: '2026-11-01T04:30:00Z',
      late: '2026-11-02T04:30:00Z', next: '2026-11-02T05:30:00Z', end: '2026-11-08T05:00:00Z', days: ['2026-11-01', '2026-11-02'] },
    { label: '春季拨快', today: '2026-03-14', before: '2026-03-08T04:59:00Z', first: '2026-03-08T05:30:00Z',
      late: '2026-03-09T03:30:00Z', next: '2026-03-09T04:30:00Z', end: '2026-03-15T04:00:00Z', days: ['2026-03-08', '2026-03-09'] },
  ])('$label：首日窗口和历史完成日都应用纽约真实偏移', async fixture => {
    // 只固定日历“今天”，不改认证时钟或数据库计时。
    const clock = vi.spyOn(Temporal.Now, 'plainDateISO').mockReturnValue(Temporal.PlainDate.from(fixture.today));
    try {
      const user = await createUser(app, `stat-dst-${fixture.today}`);
      const exerciseId = await findExerciseId('卧推');
      for (const [at, weight] of [[fixture.before, 999], [fixture.first, 100], [fixture.late, 110], [fixture.next, 120], [fixture.end, 999]] as const) {
        await prisma.workout.create({ data: { userId: user.id, startedAt: new Date(at), exercises: { create: {
          exerciseId, order: 1, sets: { create: [{ loadType: 'external', trainingPurpose: 'resistance', weight, reps: 5, setNumber: 1, completedAt: new Date(at) }] },
        } } } });
      }
      const response = await app.inject({ method: 'GET', url: `/api/statistics/exercises/${exerciseId}?range=7d&timeZone=America/New_York`, headers: authHeader(user) });
      expect(response.statusCode).toBe(200);
      expect(response.json().metric.maxWeight.map((point: { date: string; value: number }) => [point.date, point.value]))
        .toEqual([[fixture.days[0], 110], [fixture.days[1], 120]]);
      expect(response.json().metric.volume.map((point: { value: number }) => point.value)).toEqual([1050, 600]);
      expect(response.json().metric.volume[0].workouts).toHaveLength(2);
    } finally { clock.mockRestore(); }
  });

  it('命名时区必填，非法时区和单一数值偏移返回 400', async () => {
    const user = await createUser(app, 'stat-invalid-zone');
    const exerciseId = await findExerciseId('深蹲');
    for (const query of ['', '&timeZone=invalid', '&timeZone=%2B08%3A00', '&timeZone=']) {
      const response = await app.inject({ method: 'GET', url: `/api/statistics/exercises/${exerciseId}?range=7d${query}`, headers: authHeader(user) });
      expect(response.statusCode).toBe(400);
    }
  });

  it('其他用户的统计不串数据', async () => {
    const userA = await createUser(app, 'stat-user3a');
    const userB = await createUser(app, 'stat-user3b');
    const deadliftId = await findExerciseId('硬拉');
    await seedHistory(userA.id, deadliftId, 1, [{ weight: 140, reps: 3 }]);

    const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const resB = await app.inject({
      method: 'GET',
      url: `/api/statistics/exercises/${deadliftId}?range=90d&timeZone=${timeZone}`,
      headers: authHeader(userB),
    });
    expect(resB.json().metric.volume).toHaveLength(0);
  });

  it('非法 range 返回 400，不存在动作返回 404', async () => {
    const user = await createUser(app, 'stat-user4');
    const benchId = await findExerciseId('卧推');
    const badRange = await app.inject({
      method: 'GET',
      url: `/api/statistics/exercises/${benchId}?range=99d&timeZone=UTC`,
      headers: authHeader(user),
    });
    expect(badRange.statusCode).toBe(400);

    const notFound = await app.inject({
      method: 'GET',
      url: `/api/statistics/exercises/999999?timeZone=UTC`,
      headers: authHeader(user),
    });
    expect(notFound.statusCode).toBe(404);
  });
});
