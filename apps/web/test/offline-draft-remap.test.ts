import { pendingSet } from './fixtures/pending-set';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TrainingSyncOperation, WorkoutDTO } from '@jiansheng/shared';

// 仅替换平台和云端边界；两个上下文运行真实 offline/training-persistence/session 模块。
const cloud = vi.hoisted(() => ({ sync: vi.fn() }));
vi.mock('../src/lib/platform', () => ({ isNative: () => false }));
vi.mock('@capacitor/core', () => ({ registerPlugin: () => ({}) }));
vi.mock('../src/api', () => ({ apiSyncTraining: cloud.sync, apiTrainingSyncReceipt: vi.fn(), apiGetWorkout: vi.fn(), apiResolveTrainingSync: vi.fn(), publishWorkout: vi.fn(), publishTodayWorkouts: vi.fn() }));
vi.mock('../src/api/client', () => ({ apiErrorMessage: (error: Error) => error.message }));
vi.mock('../src/api/operation', () => ({ forgetOperation: vi.fn() }));
let data: Map<string, string>;
let setItem: ReturnType<typeof vi.fn>;
const stateKey = 'js_training_state_v2:1';
const exercise = { id: 7, name: '深蹲', category: '腿' as const, isSystem: true, restSeconds: null, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
const draft = (weight: string) => ({ weight, reps: '8', updatedAt: Date.now() });
function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>(done => { resolve = done; });
  return { promise, resolve };
}
async function context() {
  const training = await import('../src/lib/training-persistence');
  const offline = await import('../src/lib/offline-training');
  const session = await import('../src/lib/session-boundary');
  await training.loadTrainingState(1); await offline.loadOfflineTraining(1);
  return { training, offline, session };
}
async function tabs() {
  const pending = pendingSet({ workoutId: 99, entryId: 100, exerciseName: '未知请求', weight: 80, reps: 8, restSeconds: 90, supplement: false });
  data.set(stateKey, JSON.stringify({ drafts: {}, pending: { [pending.id]: pending }, timer: null }));
  const a = await context();
  await a.offline.queueExercise(1, exercise, null);
  const local = a.offline.offlineRecoverySnapshot(1).workouts[0]!;
  a.training.persistDraft(1, local.id, local.exercises[0]!.id, draft('10'));
  await a.training.flushTrainingState(1);
  vi.resetModules(); const b = await context();
  await a.offline.syncOfflineTraining(1, true);
  expect(a.offline.useOfflineStatus.getState().error).toBe('');
  return { a, b, workoutId: local.id, entryId: local.exercises[0]!.id };
}
beforeEach(() => {
  vi.resetModules(); vi.useFakeTimers(); data = new Map();
  const locks = new Map<string, Promise<unknown>>();
  vi.stubGlobal('navigator', { onLine: true, locks: { request: (name: string, task: () => unknown) => {
    const next = (locks.get(name) ?? Promise.resolve()).catch(() => {}).then(task);
    locks.set(name, next); return next;
  } } });
  setItem = vi.fn((key: string, value: string) => { data.set(key, value); });
  vi.stubGlobal('localStorage', { get length() { return data.size; }, key: (i: number) => [...data.keys()][i] ?? null, getItem: (key: string) => data.get(key) ?? null, setItem, removeItem: (key: string) => data.delete(key) });
  cloud.sync.mockReset().mockImplementation(async (operations: TrainingSyncOperation[]) => {
    const workout = operations.find(op => op.kind === 'workout')!;
    const entry = operations.find(op => op.kind === 'exercise')!;
    return { ids: { [workout.localId]: 10, [entry.localId]: 20 }, workouts: [{ id: 10, startedAt: workout.startedAt, finishedAt: null, exercises: [{ id: 20, workoutId: 10, exerciseId: 7, order: 1, exercise, sets: [] }] }] };
  });
});
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('共享 offline.ids 与当前页草稿协调（真实 Web 模块双上下文）', () => {
  it.each(['input', 'delete'] as const)('他页已同步后本页未落盘的 %s 先映射，再发布正 ID 和 UI remap，重开不丢失', async mode => {
    const { b, workoutId, entryId } = await tabs();
    const pending = b.training.pendingSets(1)[0]!;
    await b.training.markAttempt(1, pending);
    if (mode === 'input') b.training.persistDraft(1, workoutId, entryId, draft('22.5'));
    else b.training.removeStoredDraft(1, workoutId, entryId);
    const publications: WorkoutDTO[][] = [];
    b.offline.bindOfflineWorkouts(workouts => {
      publications.push(workouts);
      expect(b.offline.useOfflineStatus.getState().remap).toMatchObject({ [workoutId]: 10, [entryId]: 20 });
      expect(b.training.storedDraft(1, 10, 20)?.weight).toBe(mode === 'input' ? '22.5' : undefined);
    });
    await b.offline.loadOfflineTraining(1); // storage event 使用的加载入口。
    expect(publications).toHaveLength(1); expect(publications[0]![0]!.id).toBe(10);
    expect(JSON.parse(data.get(stateKey)!).drafts[`${workoutId}:${entryId}`]).toBeUndefined();
    vi.resetModules(); const reopened = await context();
    expect(reopened.training.storedDraft(1, 10, 20)?.weight).toBe(mode === 'input' ? '22.5' : undefined);
    expect(reopened.training.pendingSets(1)).toEqual([pending]);
  });
  it('重复加载不新写、不复活旧草稿；旧 ID 事件继续映射到正 ID', async () => {
    const { a, b, workoutId, entryId } = await tabs();
    await b.offline.loadOfflineTraining(1);
    a.training.persistDraft(1, 10, 20, draft('30')); await a.training.flushTrainingState(1);
    setItem.mockClear(); const remap = b.offline.useOfflineStatus.getState().remap;
    await b.offline.loadOfflineTraining(1); await b.offline.loadOfflineTraining(1);
    expect(setItem).not.toHaveBeenCalled(); expect(b.offline.useOfflineStatus.getState().remap).toBe(remap);
    expect(JSON.parse(data.get(stateKey)!).drafts['10:20'].weight).toBe('30');
    b.training.persistDraft(1, workoutId, entryId, draft('35')); await b.training.flushTrainingState(1);
    vi.resetModules(); const reopened = await context();
    expect(reopened.training.storedDraft(1, 10, 20)?.weight).toBe('35');
  });
  it('映射写盘失败不发布正 ID，重试保留本页 dirty 输入', async () => {
    const { b, workoutId, entryId } = await tabs();
    b.training.persistDraft(1, workoutId, entryId, draft('22.5'));
    const sink = vi.fn(); b.offline.bindOfflineWorkouts(sink);
    setItem.mockImplementationOnce(() => { throw new Error('disk full'); });
    await expect(b.offline.loadOfflineTraining(1)).rejects.toThrow('disk full');
    expect(sink).not.toHaveBeenCalled(); expect(b.offline.useOfflineStatus.getState().remap).toEqual({});
    await b.offline.loadOfflineTraining(1);
    expect(sink).toHaveBeenCalledTimes(1);
    expect(JSON.parse(data.get(stateKey)!).drafts['10:20'].weight).toBe('22.5');
  });
  it('同步回执等待草稿锁时换账号，旧任务不写草稿，不消费原批次', async () => {
    const { offline, training, session } = await context();
    await offline.queueExercise(1, exercise, null);
    const local = offline.offlineRecoverySnapshot(1).workouts[0]!;
    training.persistDraft(1, local.id, local.exercises[0]!.id, draft('42'));
    await training.flushTrainingState(1);
    const original = navigator.locks.request;
    const queued = deferred(), held = deferred();
    const request = vi.spyOn(navigator.locks, 'request').mockImplementation(((name: string, task: () => unknown) => {
      if (name === 'js_training_pending_access:1') return original(name, async () => { queued.resolve(); await held.promise; return task(); });
      return original(name, task);
    }) as typeof navigator.locks.request);
    const before = data.get(stateKey);
    const upload = offline.syncOfflineTraining(1, true);
    await queued.promise;
    const frozen = data.get('js_training_offline_v1:1')!;
    expect(JSON.parse(frozen).batch.attempted).toBe(true);
    session.advanceSession(); held.resolve(); await upload;
    expect(data.get(stateKey)).toBe(before);
    expect(data.get('js_training_offline_v1:1')).toBe(frozen);
    expect(offline.useOfflineStatus.getState().remap).toEqual({});
    request.mockRestore();
  });
  it('映射等待草稿锁时切换账号，旧加载不写盘、不发布新账号 remap 或 workouts', async () => {
    const { b } = await tabs();
    const held = deferred(), entered = deferred();
    const blocker = navigator.locks.request('js_training_pending_access:1', () => { entered.resolve(); return held.promise; });
    await entered.promise;
    const original = navigator.locks.request;
    const request = vi.spyOn(navigator.locks, 'request');
    const mappingQueued = deferred();
    request.mockImplementation(((name: string, task: () => unknown) => {
      if (name === 'js_training_pending_access:1') mappingQueued.resolve();
      return original(name, task);
    }) as typeof navigator.locks.request);
    const sink = vi.fn(); b.offline.bindOfflineWorkouts(sink);
    setItem.mockClear();
    const loading = b.offline.loadOfflineTraining(1);
    const rejected = expect(loading).rejects.toThrow('账号已切换');
    await mappingQueued.promise; b.session.advanceSession();
    held.resolve(); await blocker; await rejected;
    expect(setItem).not.toHaveBeenCalled(); expect(sink).not.toHaveBeenCalled();
    expect(b.offline.useOfflineStatus.getState().remap).toEqual({});
    await b.training.loadTrainingState(2); await b.offline.loadOfflineTraining(2);
    expect(b.offline.offlineRecoverySnapshot(2).workouts).toEqual([]);
    expect(b.training.storedDraft(2, 10, 20)).toBeNull();
    request.mockRestore();
  });
});
