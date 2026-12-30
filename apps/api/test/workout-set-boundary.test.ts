import { describe, expect, it, vi } from 'vitest';
import { Prisma } from '../src/generated/prisma';
import { addWorkoutSets } from '../src/modules/workouts/service';

// 单组便捷包装仅供本文件构造边界场景。
const addWorkoutSet = async (db: Parameters<typeof addWorkoutSets>[0], userId: number, workoutExerciseId: number, weight: number, reps: number,
  completedAt?: Date, supplement = false, touchedWorkouts?: Set<number>) =>
  (await addWorkoutSets(db, userId, [{ workoutExerciseId, weight, reps, completedAt, supplement }], touchedWorkouts))[0]!;

const startedAt = new Date('2025-01-01T10:00:00Z');
const finishedAt = new Date('2025-01-01T11:00:00Z');
function fixture(owned = true, finished: Date | null = finishedAt) {
  const aggregate = vi.fn().mockResolvedValue([{ workoutExerciseId: 20, _max: { setNumber: 2 } }]);
  const create = vi.fn().mockResolvedValue([{ id: 30, workoutExerciseId: 20, weight: new Prisma.Decimal(40), reps: 8, setNumber: 3, completedAt: finishedAt }]);
  const query = vi.fn().mockResolvedValue(owned ? [{ id: 20, workoutId: 10, startedAt, finishedAt: finished }] : []);
  const db = { $queryRaw: query, workoutSet: { groupBy: aggregate, createManyAndReturn: create } } as unknown as Prisma.TransactionClient;
  return { db, aggregate, create };
}

describe('新增组服务边界（不连接数据库）', () => {
  it('不提供完成时间也不能把默认普通组写入已结束训练', async () => {
    const { db, aggregate, create } = fixture();
    await expect(addWorkoutSet(db, 1, 20, 40, 8)).rejects.toMatchObject({ message: '这次训练已结束，请明确开启补记' });
    expect(aggregate).not.toHaveBeenCalled(); expect(create).not.toHaveBeenCalled();
  });
  it('提供完成时间的普通组同样拒绝；显式补记才成功', async () => {
    const { db, create } = fixture();
    await expect(addWorkoutSet(db, 1, 20, 40, 8, finishedAt, false)).rejects.toThrow('请明确开启补记');
    expect(create).not.toHaveBeenCalled();
    const touched = new Set<number>();
    await expect(addWorkoutSet(db, 1, 20, 40, 8, undefined, true, touched)).resolves.toMatchObject({ id: 30, setNumber: 3 });
    expect(touched).toEqual(new Set([10]));
    expect(create).toHaveBeenCalledTimes(1);
  });
  it('补记不绕过所有权或训练开始时间校验', async () => {
    const foreign = fixture(false);
    await expect(addWorkoutSet(foreign.db, 2, 20, 40, 8, undefined, true)).rejects.toThrow('训练动作不存在');
    expect(foreign.create).not.toHaveBeenCalled();
    const owned = fixture();
    await expect(addWorkoutSet(owned.db, 1, 20, 40, 8, new Date(startedAt.getTime() - 1), true)).rejects.toThrow('组完成时间早于训练开始');
    expect(owned.create).not.toHaveBeenCalled();
  });
  it('未结束训练可使用普通录入，不必伪装成补记', async () => {
    const { db, create } = fixture(true, null);
    await expect(addWorkoutSet(db, 1, 20, 40, 8)).resolves.toMatchObject({ id: 30 });
    expect(create).toHaveBeenCalledTimes(1);
  });
});
