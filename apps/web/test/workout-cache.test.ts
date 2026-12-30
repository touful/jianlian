import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import axios from 'axios';
const storage = vi.hoisted(() => {
  const data = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => data.set(key, value), removeItem: (key: string) => data.delete(key) });
  return data;
});
vi.mock('../src/lib/training-persistence', () => ({ readTrainingStorage: async (key: string) => storage.get(key) ?? null, writeTrainingStorage: async (key: string, value: string) => { storage.set(key, value); }, remapTrainingDrafts: vi.fn(), SAFE_RETRY_MS: 6 * 86400000 }));
import type { TrainingSyncOperation, TrainingSyncResult, WorkoutDTO, WorkoutSetDTO } from '@jiansheng/shared';
import { apiListWorkouts, apiGetWorkout, apiSyncTraining, apiUpdateWorkoutSet, apiDeleteWorkoutSet, apiDeleteWorkoutExercise, publishTodayWorkouts } from '../src/api';
import { advanceSession } from '../src/lib/session-boundary';
import { useWorkoutStore } from '../src/stores/workout';
import { useAuthStore } from '../src/stores/auth';
import { loadOfflineTraining, offlineRecoverySnapshot, queueRecord, rememberExercises, rememberWorkouts, syncOfflineTraining, useOfflineStatus, withRemoteTrainingLock } from '../src/lib/offline-training';

vi.mock('../src/api', () => ({
  apiListWorkouts: vi.fn(), apiGetWorkout: vi.fn(), apiSyncTraining: vi.fn(), publishWorkout: vi.fn(), publishTodayWorkouts: vi.fn(),
  apiAddWorkoutSet: vi.fn(), apiAddWorkoutExercise: vi.fn(), apiCreateWorkout: vi.fn(),
  apiDeleteWorkoutExercise: vi.fn(), apiDeleteWorkoutSet: vi.fn(), apiFinishWorkout: vi.fn(), apiUpdateWorkoutSet: vi.fn(),
}));

beforeEach(() => { advanceSession(); storage.clear(); useAuthStore.setState({ user: null }); vi.clearAllMocks(); vi.stubGlobal('navigator', { onLine: false }); vi.useFakeTimers(); vi.setSystemTime(new Date(2026, 8, 30, 23, 59, 59)); });
afterEach(() => { advanceSession(); vi.useRealTimers(); vi.unstubAllGlobals(); });
const workout = { id: 1, startedAt: new Date(2026, 8, 30).toISOString(), finishedAt: null, exercises: [{ id: 11, sets: [] }] } as unknown as WorkoutDTO;
const row = { id: 1, workoutExerciseId: 11, setNumber: 1, weight: 10, reps: 8 } as WorkoutSetDTO;

const scope = { workoutId: 42, startedAt: new Date(2026, 8, 20).toISOString(), exerciseId: 7 };
const exercise = { id: 7, name: '深蹲', category: '腿' as const, isSystem: true, restSeconds: null, createdAt: workout.startedAt, updatedAt: workout.startedAt };
const completeWorkout: WorkoutDTO = { ...workout, exercises: [{ id: 11, workoutId: 1, exerciseId: 7, exercise, order: 1, sets: [] }] };
function login() { useAuthStore.setState({ user: { id: 321 } as any }); }
function deferred<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>(done => { resolve = done; }); return { promise, resolve }; }
/** 模拟已发出但未确认的同步批次（他处写盘），内容与队列前缀一致。 */
function withOutstandingBatch(state: ReturnType<typeof offlineRecoverySnapshot>) {
  const op = { kind: 'set' as const, localId: -200, entryId: 11, weight: 80, reps: 8, completedAt: new Date().toISOString(), supplement: false };
  const operations = [op, ...state.operations];
  return { ...state, operations, batch: { key: crypto.randomUUID(), createdAt: Date.now(), count: 1, operations: [op], attempted: true } };
}

describe('历史受保护命令', () => {
  it('不依赖今日列表：传入历史 scope 并返回保存响应', async () => {
    login(); vi.mocked(apiUpdateWorkoutSet).mockResolvedValue(row);
    expect(await useWorkoutStore.getState().updateSet(row.id, { weight: 10, reps: 8 }, scope)).toEqual(row);
    expect(apiUpdateWorkoutSet).toHaveBeenCalledWith(row.id, { weight: 10, reps: 8 }, scope);
    await useWorkoutStore.getState().removeSet(row.id, scope);
    expect(apiDeleteWorkoutSet).toHaveBeenCalledWith(row.id, scope);
    await useWorkoutStore.getState().removeExercise(11, scope);
    expect(apiDeleteWorkoutExercise).toHaveBeenCalledWith(11, scope);
  });
  it('只有未发出的本机记录时，修改和删除已同步的组照常发送', async () => {
    login(); await rememberWorkouts(321, [completeWorkout]);
    await queueRecord(321, 11, { weight: 80, reps: 8 });
    vi.mocked(apiUpdateWorkoutSet).mockResolvedValue(row);
    expect(await useWorkoutStore.getState().updateSet(1, { weight: 10, reps: 8 }, scope)).toEqual(row);
    await useWorkoutStore.getState().removeSet(1, scope);
    expect(apiUpdateWorkoutSet).toHaveBeenCalledOnce(); expect(apiDeleteWorkoutSet).toHaveBeenCalledOnce();
    expect(offlineRecoverySnapshot(321).operations).toHaveLength(1);
  });
  it('未同步组仍引用的动作不能远端删除', async () => {
    login(); await rememberWorkouts(321, [completeWorkout]);
    await queueRecord(321, 11, { weight: 80, reps: 8 });
    await expect(useWorkoutStore.getState().removeExercise(11, scope)).rejects.toThrow('同步后');
    expect(apiDeleteWorkoutExercise).not.toHaveBeenCalled();
  });
  it('在途批次中的本机组：等同步确认后改用服务器 ID 修改，不报错也不改写已发出的批次', async () => {
    login(); await rememberWorkouts(321, [completeWorkout]);
    await queueRecord(321, 11, { weight: 80, reps: 8 });
    const queued = offlineRecoverySnapshot(321).operations[0] as Extract<TrainingSyncOperation, { kind: 'set' }>;
    vi.stubGlobal('navigator', { onLine: true });
    const response = deferred<TrainingSyncResult>();
    vi.mocked(apiSyncTraining).mockReturnValueOnce(response.promise);
    const syncing = syncOfflineTraining(321, true);
    await vi.waitFor(() => expect(apiSyncTraining).toHaveBeenCalled());
    const saved = { ...row, id: 999, weight: 82.5 };
    vi.mocked(apiUpdateWorkoutSet).mockResolvedValue(saved);
    const edit = useWorkoutStore.getState().updateSet(queued.localId, { weight: 82.5, reps: 8 }, scope);
    const synced = { id: 999, workoutExerciseId: 11, weight: 80, reps: 8, setNumber: 1, completedAt: queued.completedAt };
    response.resolve({ ids: { [String(queued.localId)]: 999 }, workouts: [{ ...completeWorkout, exercises: [{ ...completeWorkout.exercises[0]!, sets: [synced] }] }] });
    await syncing;
    expect(await edit).toEqual(saved);
    expect(apiUpdateWorkoutSet).toHaveBeenCalledWith(999, { weight: 82.5, reps: 8 }, scope);
    expect(vi.mocked(apiSyncTraining).mock.calls[0]![0]).toEqual([queued]);
  });
  it('已发出未确认的批次存在时，历史编辑与删除均不发送请求', async () => {
    login(); await rememberWorkouts(321, [completeWorkout]);
    storage.set('js_training_offline_v1:321', JSON.stringify(withOutstandingBatch(offlineRecoverySnapshot(321))));
    await expect(useWorkoutStore.getState().updateSet(1, { weight: 10, reps: 8 }, scope)).rejects.toThrow('同步后');
    await expect(useWorkoutStore.getState().removeSet(1, scope)).rejects.toThrow('同步后');
    expect(apiUpdateWorkoutSet).not.toHaveBeenCalled(); expect(apiDeleteWorkoutSet).not.toHaveBeenCalled();
  });
  it('等待同账号网络锁时仍可本机录入，获锁后重新检查未确认批次', async () => {
    login(); await rememberWorkouts(321, [completeWorkout]);
    const entered = deferred<void>(), release = deferred<void>();
    const lock = withRemoteTrainingLock(321, async () => { entered.resolve(); await release.promise; });
    await entered.promise;
    const edit = useWorkoutStore.getState().updateSet(1, { weight: 10, reps: 8 }, scope);
    const rejected = expect(edit).rejects.toThrow('同步后');
    await queueRecord(321, 11, { weight: 80, reps: 8 });
    expect(useOfflineStatus.getState().pending).toBe(1);
    // 持锁的同步已发出批次但未确认（例如响应丢失）。
    storage.set('js_training_offline_v1:321', JSON.stringify(withOutstandingBatch(offlineRecoverySnapshot(321))));
    release.resolve(); await lock; await rejected;
    expect(apiUpdateWorkoutSet).not.toHaveBeenCalled();
  });
  it('锁内重读其他标签页的未确认批次，即使当前内存尚未发布也禁止修改', async () => {
    login(); await rememberWorkouts(321, [completeWorkout]);
    const disk = withOutstandingBatch(offlineRecoverySnapshot(321));
    storage.set('js_training_offline_v1:321', JSON.stringify(disk));
    expect(useOfflineStatus.getState().pending).toBe(0);
    await expect(useWorkoutStore.getState().updateSet(1, { weight: 10, reps: 8 }, scope)).rejects.toThrow('同步后');
    expect(apiUpdateWorkoutSet).not.toHaveBeenCalled();
    expect(offlineRecoverySnapshot(321).operations).toEqual(disk.operations);
  });
  it('获锁前切账号取消旧命令，不把静默 return 当成成功', async () => {
    login(); const entered = deferred<void>(), release = deferred<void>();
    const lock = withRemoteTrainingLock(321, async () => { entered.resolve(); await release.promise; });
    await entered.promise;
    const edit = useWorkoutStore.getState().removeSet(1, scope);
    const rejected = expect(edit).rejects.toThrow('账号已切换');
    advanceSession(); useAuthStore.setState({ user: { id: 322 } as any });
    release.resolve(); await lock; await rejected;
    expect(apiDeleteWorkoutSet).not.toHaveBeenCalled();
  });
  it('请求中切账号拒绝迟到编辑响应，历史局部 state 不会拿到成功结果', async () => {
    login(); const response = deferred<WorkoutSetDTO>(), entered = deferred<void>();
    vi.mocked(apiUpdateWorkoutSet).mockImplementationOnce(() => { entered.resolve(); return response.promise; });
    const edit = useWorkoutStore.getState().updateSet(1, { weight: 10, reps: 8 }, scope);
    const rejected = expect(edit).rejects.toThrow('账号已切换');
    await entered.promise; advanceSession(); useAuthStore.setState({ user: { id: 322 } as any });
    response.resolve(row); await rejected;
    expect(useWorkoutStore.getState().workouts).toEqual([]);
  });
});

describe('训练缓存日期和保存并发', () => {
  it('跨午夜回查仅本机未结束正 ID，他端结束/删除不永远残留，今日缓存不混入跨日', async () => {
    login(); await rememberWorkouts(321, [completeWorkout, { ...completeWorkout, id: 2, exercises: [] }]);
    vi.setSystemTime(new Date(2026, 9, 1, 0, 1));
    const finished = { ...completeWorkout, finishedAt: new Date().toISOString() };
    vi.mocked(apiGetWorkout).mockImplementation(async id => {
      if (id === 1) return finished;
      throw new axios.AxiosError('deleted', undefined, undefined, undefined, { status: 404 } as any);
    });
    vi.mocked(apiListWorkouts).mockResolvedValue([]);
    expect(await useWorkoutStore.getState().load(true)).toBe(true);
    expect(apiGetWorkout).toHaveBeenCalledTimes(2);
    expect(apiGetWorkout).toHaveBeenCalledWith(1, { uncached: true });
    expect(useWorkoutStore.getState().workouts).toEqual([finished]);
    expect(useWorkoutStore.getState().activeWorkoutId).toBeNull();
    useWorkoutStore.getState().acceptSet(row);
    expect(publishTodayWorkouts).toHaveBeenLastCalledWith(expect.any(String), expect.any(String), []);
  });
  it('跨日定点回查网络失败保留本机训练，不当作远端删除', async () => {
    login(); await rememberWorkouts(321, [completeWorkout]);
    vi.setSystemTime(new Date(2026, 9, 1, 0, 1));
    vi.mocked(apiListWorkouts).mockResolvedValue([]);
    vi.mocked(apiGetWorkout).mockRejectedValueOnce(new axios.AxiosError('offline', 'ERR_NETWORK'));
    await expect(useWorkoutStore.getState().load(true)).rejects.toThrow('offline');
    expect(useWorkoutStore.getState().activeWorkoutId).toBe(1);
    expect(offlineRecoverySnapshot(321).workouts).toEqual([completeWorkout]);
  });
  it('跨日未结束训练可以 finishActive，完成后不再作为 active', async () => {
    login(); await rememberWorkouts(321, [completeWorkout]);
    vi.setSystemTime(new Date(2026, 9, 1, 0, 1));
    await loadOfflineTraining(321);
    expect(useWorkoutStore.getState().activeWorkoutId).toBe(1);
    await useWorkoutStore.getState().finishActive();
    expect(useWorkoutStore.getState().activeWorkoutId).toBeNull();
    expect(useWorkoutStore.getState().workouts[0]!.finishedAt).not.toBeNull();
    expect(publishTodayWorkouts).toHaveBeenLastCalledWith(expect.any(String), expect.any(String), []);
    expect(offlineRecoverySnapshot(321).operations).toEqual([{ kind: 'finish', workoutId: 1, finishedAt: new Date().toISOString() }]);
  });
  it('已提交同步响应挂起时切页 load 再 queue 不重复，且不等待网络锁', async () => {
    login(); vi.stubGlobal('navigator', { onLine: true });
    await rememberWorkouts(321, [completeWorkout]); await queueRecord(321, 11, { weight: 80, reps: 8 });
    const response = deferred<any>(), entered = deferred<void>();
    vi.mocked(apiSyncTraining).mockImplementationOnce(() => { entered.resolve(); return response.promise; });
    const syncing = syncOfflineTraining(321, true); await entered.promise;
    const batch = offlineRecoverySnapshot(321).batch!, op = batch.operations[0]!;
    if (op.kind !== 'set') throw new Error('expected set');
    const committed: WorkoutDTO = { ...completeWorkout, exercises: [{ ...completeWorkout.exercises[0]!, sets: [{ ...row, completedAt: op.completedAt }] }] };
    vi.mocked(apiListWorkouts).mockResolvedValue([committed]);
    expect(await useWorkoutStore.getState().load(true)).toBe(false);
    await queueRecord(321, 11, { weight: 80, reps: 8 });
    expect(useWorkoutStore.getState().workouts[0]!.exercises[0]!.sets).toHaveLength(2);
    response.resolve({ ids: { [op.localId]: row.id }, workouts: [committed] }); await syncing;
    expect(useWorkoutStore.getState().workouts[0]!.exercises[0]!.sets).toHaveLength(2);
    expect(useOfflineStatus.getState().pending).toBe(1);
  });
  it('读取跨午夜仍标记请求所属日期，不把昨日数据发布成今日缓存', async () => {
    let resolve!: (value: WorkoutDTO[]) => void;
    vi.mocked(apiListWorkouts).mockReturnValue(new Promise(done => { resolve = done; }));
    const pending = useWorkoutStore.getState().load();
    vi.setSystemTime(new Date(2026, 9, 1, 0, 0, 1)); resolve([workout]);
    expect(await pending).toBe(true); expect(useWorkoutStore.getState().loadedDay).toBe('2026-09-30');
    useWorkoutStore.getState().acceptSet(row);
    expect(publishTodayWorkouts).not.toHaveBeenCalled();
  });
  it('冷启动本机为空，先保存动作目录不会让在途训练列表失效', async () => {
    login(); await loadOfflineTraining(321);
    const response = deferred<WorkoutDTO[]>();
    vi.mocked(apiListWorkouts).mockReturnValueOnce(response.promise);
    const pending = useWorkoutStore.getState().load();
    await rememberExercises(321, [exercise]);
    response.resolve([completeWorkout]);
    expect(await pending).toBe(true);
    expect(useWorkoutStore.getState().activeWorkoutId).toBe(1);
    expect(offlineRecoverySnapshot(321).workouts).toEqual([completeWorkout]);
  });
  it('冷启动两个账号的训练视图均为空时，旧账号迟到的列表不能写入新会话', async () => {
    login(); await loadOfflineTraining(321);
    const response = deferred<WorkoutDTO[]>();
    vi.mocked(apiListWorkouts).mockReturnValueOnce(response.promise);
    const pending = useWorkoutStore.getState().load();
    await rememberExercises(321, [exercise]);
    advanceSession(); useAuthStore.setState({ user: { id: 322 } as any });
    await loadOfflineTraining(322);
    response.resolve([completeWorkout]);
    expect(await pending).toBe(false);
    expect(useWorkoutStore.getState().workouts).toEqual([]);
    expect(offlineRecoverySnapshot(322).workouts).toEqual([]);
    expect(storage.has('js_training_offline_v1:322')).toBe(false);
  });
  it('加载期间保存成功，慢读取不能覆盖刚合并的组', async () => {
    useWorkoutStore.setState({ workouts: [workout], loadedDay: '2026-09-30' });
    let resolve!: (value: WorkoutDTO[]) => void;
    vi.mocked(apiListWorkouts).mockReturnValue(new Promise(done => { resolve = done; }));
    const pending = useWorkoutStore.getState().load();
    useWorkoutStore.getState().acceptSet(row); resolve([workout]);
    expect(await pending).toBe(false);
    expect(useWorkoutStore.getState().workouts[0]!.exercises[0]!.sets).toEqual([row]);
  });
});
