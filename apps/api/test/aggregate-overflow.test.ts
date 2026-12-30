import { beforeEach, describe, expect, it } from 'vitest';
import { createUser, getApp, resetDb, authHeader } from './helpers';
import { prisma } from '../src/db';
import { currentExerciseSummaries } from '../src/modules/workouts/history';
import { entryTotals, exerciseProgress } from '../src/modules/mcp/queries';
import { activitySummary } from '../src/modules/activity-summary';
import { getExerciseStats } from '../src/modules/statistics/service';

beforeEach(resetDb);
describe('PG大累计秒数不溢出或泄漏BigInt', () => {
  it('合法24856组跨过Int32后，历史/MCP/活动/统计仍输出精确JSON数字', async () => {
    const app = await getApp(), user = await createUser(app, 'duration-overflow');
    const exercise = await prisma.exercise.findFirstOrThrow({ where: { isSystem: true } });
    const now = new Date(), start = new Date(+now - 10000);
    const w = await prisma.workout.create({ data: { userId: user.id, startedAt: start, exercises: { create: { exerciseId: exercise.id, order: 1 } } }, include: { exercises: true } });
    const entry = w.exercises[0]!.id;
    await prisma.$executeRaw`INSERT INTO "WorkoutSet" ("workoutExerciseId","recordType","loadType","trainingPurpose",weight,reps,"durationSeconds","setNumber","completedAt","updatedAt")
      SELECT ${entry},'timed','bodyweight','resistance',NULL,NULL,86400,n,${now},${now} FROM generate_series(1,24856) AS n`;
    const expected = 24856 * 86400;
    const date = now.toISOString().slice(0, 10), tomorrow = new Date(Date.parse(`${date}T00:00:00Z`) + 86400000).toISOString().slice(0, 10);
    const range = { from: new Date(`${date}T00:00:00Z`), to: new Date(`${tomorrow}T00:00:00Z`), fromDate: date, toDate: tomorrow, timeZone: 'UTC' };
    expect((await currentExerciseSummaries(prisma, user.id, [w.id])).get(entry)?.durationSeconds).toBe(expected);
    expect((await entryTotals(prisma, user.id, [w.id])).get(entry)?.durationSeconds).toBe(expected);
    expect((await exerciseProgress(prisma, user.id, exercise.id, range, false)).days[0]?.durationSeconds).toBe(expected);
    expect((await activitySummary(prisma, user.id, range, 'completedAt')).staticSeconds).toBe(expected);
    expect((await getExerciseStats(prisma, user.id, exercise.id, '7d', 'UTC')).metric.durationSeconds?.[0]?.value).toBe(expected);
    const res = await app.inject({ url: `/api/workouts/history?from=${range.from.toISOString()}&to=${range.to.toISOString()}`, headers: authHeader(user) });
    expect(res.statusCode).toBe(200); expect(res.json().workouts[0].exerciseSummaries[0].durationSeconds).toBe(expected);
  });
});
