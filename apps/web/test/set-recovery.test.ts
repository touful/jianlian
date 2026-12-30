import { pendingSet } from './fixtures/pending-set';
import type { PendingSet } from '../src/lib/training-persistence';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ get: vi.fn(), add: vi.fn(), workout: vi.fn(), accept: vi.fn(), acceptSet: vi.fn(), start: vi.fn() }));
vi.mock('../src/lib/platform', () => ({ isNative: () => false }));
vi.mock('../src/api/client', () => ({ http: { get: mocks.get, request: vi.fn() } }));
vi.mock('../src/api', () => ({ apiGetWorkout: mocks.workout, apiAddWorkoutSet: mocks.add }));
vi.mock('../src/stores/workout', () => ({ useWorkoutStore: { getState: () => ({ workouts: [{ id: 1, finishedAt: null }], acceptWorkout: mocks.accept, acceptSet: mocks.acceptSet }) } }));
vi.mock('../src/stores/timer', () => ({ useTimerStore: { getState: () => ({ running: false, paused: false, endTs: null, token: '', start: mocks.start }) } }));
import { loadTrainingState, markAttempt, pendingSets, SAFE_RETRY_MS } from '../src/lib/training-persistence';
import { submitPendingSet, reconcilePendingSets } from '../src/lib/set-recovery';
import { advanceSession } from '../src/lib/session-boundary';
let userId = 100;
const input = { workoutId: 1, entryId: 2, exerciseName: '深蹲', weight: 80, reps: 8, restSeconds: 90, supplement: false };
beforeEach(async () => {
  advanceSession(); userId++; vi.clearAllMocks();
  const data = new Map<string, string>();
  vi.stubGlobal('localStorage', { get length() { return data.size; }, key: (index: number) => [...data.keys()][index] ?? null, removeItem: (key: string) => data.delete(key), getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => data.set(key, value) });
  mocks.get.mockResolvedValue({ data: { receipts: [] } });
  mocks.workout.mockResolvedValue({ id: 1, finishedAt: null, exercises: [{ id: 2, sets: [] }] });
  mocks.add.mockResolvedValue({ id: 9, workoutExerciseId: 2, weight: 80, reps: 8, completedAt: new Date().toISOString() });
});
afterEach(() => vi.unstubAllGlobals());
async function restore(...values: PendingSet[]) {
  localStorage.setItem(`js_training_state_v2:${userId}`, JSON.stringify({ drafts: {}, pending: Object.fromEntries(values.map(value => [value.id, value])), timer: null }));
  await loadTrainingState(userId);
}
describe('待确认组恢复', () => {
  it('旧版首次尚未发送的普通组在原训练结束后不新增，保留原凭据供核对', async () => {
    const value = pendingSet(input); await restore(value);
    mocks.workout.mockResolvedValueOnce({ id: 1, finishedAt: new Date().toISOString(), exercises: [] });
    await expect(submitPendingSet(userId, value)).rejects.toThrow('原训练已结束');
    expect(mocks.add).not.toHaveBeenCalled(); expect(pendingSets(userId)).toHaveLength(1);
    expect(value.attempted).toBe(false);
  });
  it('不同动作响应乱序时保留后完成组的休息，即使它的休息时长更短', async () => {
    const a = pendingSet({ ...input, restSeconds: 180 });
    const b = pendingSet({ ...input, entryId: 3, restSeconds: 30 }); await restore(a, b);
    let releaseA!: (value: unknown) => void, releaseB!: (value: unknown) => void;
    mocks.add.mockImplementation((entryId: number) => new Promise(resolve => { if (entryId === 2) releaseA = resolve; else releaseB = resolve; }));
    const pa = submitPendingSet(userId, a), pb = submitPendingSet(userId, b);
    await vi.waitFor(() => expect(releaseB).toBeTypeOf('function'));
    const later = Date.now(), earlier = later - 1000;
    releaseB({ id: 11, workoutExerciseId: 3, completedAt: new Date(later).toISOString() }); await pb;
    releaseA({ id: 10, workoutExerciseId: 2, completedAt: new Date(earlier).toISOString() }); await pa;
    expect(mocks.start).toHaveBeenCalledTimes(1); expect(mocks.start.mock.calls[0]).toEqual([30, later + 30000, b.id, later]);
  });
  it('响应丢失后查原回执，只取当前详情，不再次 POST 或复活已删除组', async () => {
    const value = pendingSet(input); await restore(value); await markAttempt(userId, value);
    mocks.get.mockResolvedValue({ data: { receipts: [{ key: value.id, setId: 9, entryId: 2 }] } });
    await submitPendingSet(userId, value);
    expect(mocks.add).not.toHaveBeenCalled(); expect(mocks.acceptSet).not.toHaveBeenCalled();
    expect(mocks.accept).toHaveBeenCalledWith({ id: 1, finishedAt: null, exercises: [{ id: 2, sets: [] }] });
    expect(pendingSets(userId)).toEqual([]); expect(mocks.start).not.toHaveBeenCalled();
  });
  it('旧记录的显式重试沿用原标识', async () => {
    const value = pendingSet(input); await restore(value); await markAttempt(userId, value);
    await submitPendingSet(userId, value);
    expect(mocks.add.mock.calls[0][4]).toEqual({ key: value.id, createdAt: value.createdAt });
  });
  it('超期未知结果只查回执，不新增；无待确认记录零读取', async () => {
    await reconcilePendingSets(userId); expect(mocks.get).not.toHaveBeenCalled();
    const value = pendingSet(input); await restore(value); value.createdAt = Date.now() - SAFE_RETRY_MS - 1000; await markAttempt(userId, value);
    await expect(submitPendingSet(userId, value)).rejects.toThrow('期限');
    expect(mocks.add).not.toHaveBeenCalled(); expect(pendingSets(userId)).toHaveLength(1);
  });
  it('账号切换期间的回执不改写新账号视图或清除旧账号原凭据', async () => {
    const value = pendingSet(input); await restore(value); await markAttempt(userId, value);
    mocks.get.mockImplementationOnce(async () => { advanceSession(); return { data: { receipts: [{ key: value.id, setId: 9, entryId: 2 }] } }; });
    await expect(submitPendingSet(userId, value)).rejects.toThrow('账号');
    expect(mocks.accept).not.toHaveBeenCalled(); expect(pendingSets(userId)).toHaveLength(1);
  });
});
