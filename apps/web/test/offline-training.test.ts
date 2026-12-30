import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import axios from 'axios';
import type { TrainingSyncOperation, TrainingSyncResult, WorkoutDTO } from '@jiansheng/shared';
const mocks = vi.hoisted(() => ({ read: vi.fn(), write: vi.fn(), sync: vi.fn(), receipt: vi.fn(), get: vi.fn(), remap: vi.fn(), resolve: vi.fn(), native: false }));
vi.mock('../src/lib/platform', () => ({ isNative: () => mocks.native }));
vi.mock('../src/lib/training-persistence', () => ({ readTrainingStorage: mocks.read, writeTrainingStorage: mocks.write, remapTrainingDrafts: mocks.remap, SAFE_RETRY_MS: 6 * 86400000 }));
vi.mock('../src/api', () => ({ apiSyncTraining: mocks.sync, apiTrainingSyncReceipt: mocks.receipt, apiGetWorkout: mocks.get, apiResolveTrainingSync: mocks.resolve, publishWorkout: vi.fn(), publishTodayWorkouts: vi.fn() }));
vi.mock('../src/api/client', () => ({ apiErrorMessage: (error: Error) => error.message }));
vi.mock('../src/api/operation', () => ({ forgetOperation: vi.fn() }));
import { bindOfflineWorkouts, deleteQueuedExercise, deleteQueuedSet, editQueuedRecord, loadOfflineTraining, queueExercise, queueRecord, queueFinish, rememberWorkouts, rememberExercises, recoverOfflineTraining, offlineRecoverySnapshot, pendingExerciseFrequency, syncOfflineTraining, useOfflineStatus, TRAINING_CHECKPOINT_MS } from '../src/lib/offline-training';
import { advanceSession } from '../src/lib/session-boundary';
let userId = 200, displayed: WorkoutDTO[], data: Map<string, string>, serial: number;
const exercise = { id: 7, name: '深蹲', category: '腿' as const, isSystem: true, restSeconds: null, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
function server(operations: TrainingSyncOperation[]): TrainingSyncResult {
  const ids: Record<string, number> = {}, workouts: WorkoutDTO[] = structuredClone(offlineRecoverySnapshot(userId).workouts.filter(w => w.id > 0))
    .map(w => ({ ...w, exercises: w.exercises.filter(e => e.id > 0).map(e => ({ ...e, sets: e.sets.filter(s => s.id > 0) })) }));
  for (const op of operations) {
    if (op.kind === 'workout') { ids[op.localId] = ++serial; workouts.push({ id: serial, startedAt: op.startedAt, finishedAt: null, exercises: [] }); }
    if (op.kind === 'exercise') {
      ids[op.localId] = ++serial;
      const w = workouts.find(w => w.id === (ids[op.workoutId] ?? op.workoutId))!;
      w.exercises.push({ id: serial, workoutId: w.id, exerciseId: exercise.id, exercise, order: w.exercises.length + 1, sets: [] });
    }
    if (op.kind === 'set') {
      ids[op.localId] = ++serial;
      const e = workouts.flatMap(w => w.exercises).find(e => e.id === (ids[op.entryId] ?? op.entryId))!;
      e.sets.push({ id: serial, workoutExerciseId: e.id, weight: op.weight, reps: op.reps, setNumber: e.sets.length + 1, completedAt: op.completedAt });
    }
    if (op.kind === 'finish') workouts.find(w => w.id === (ids[op.workoutId] ?? op.workoutId))!.finishedAt = op.finishedAt;
  }
  return { ids, workouts };
}
beforeEach(async () => {
  advanceSession(); userId++; displayed = []; data = new Map(); serial = 1000; vi.clearAllMocks();
  mocks.native = false;
  vi.stubGlobal('navigator', { onLine: true });
  mocks.read.mockImplementation(async (key: string) => data.get(key) ?? null);
  mocks.write.mockImplementation(async (key: string, value: string) => { data.set(key, value); });
  mocks.remap.mockResolvedValue(undefined);
  mocks.sync.mockImplementation(async (operations: TrainingSyncOperation[]) => server(operations));
  mocks.receipt.mockResolvedValue(null);
  mocks.resolve.mockResolvedValue({ status: 'closed' });
  bindOfflineWorkouts(w => { displayed = w; });
  await loadOfflineTraining(userId);
});
afterEach(() => { advanceSession(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
describe('本机训练与不可变批量同步', () => {
  it('离线计频按不同场次合并，空动作不计，同一训练重复条目或已同步组不重复计次', async () => {
    const reference = [{ exerciseId: 7, workoutCount: 4, lastCompletedAt: '2026-01-01T00:00:00.000Z' }];
    const count = () => pendingExerciseFrequency(userId, reference)[0]!.workoutCount;
    await queueExercise(userId, exercise, null);
    expect(count()).toBe(4);
    const first = displayed[0]!;
    await queueRecord(userId, first.exercises[0]!.id, { weight: 40, reps: 5 });
    await queueExercise(userId, exercise, first.id);
    await queueRecord(userId, displayed[0]!.exercises[1]!.id, { weight: 42, reps: 5 });
    expect(count()).toBe(5);
    await queueExercise(userId, exercise, null);
    await queueRecord(userId, displayed[1]!.exercises[0]!.id, { weight: 45, reps: 6 });
    expect(count()).toBe(6);
    expect(pendingExerciseFrequency(userId, [])[0]!.workoutCount).toBe(2);
    expect(pendingExerciseFrequency(userId + 1, [])).toEqual([]);
    expect(reference[0]).toEqual({ exerciseId: 7, workoutCount: 4, lastCompletedAt: '2026-01-01T00:00:00.000Z' });
    await syncOfflineTraining(userId, true);
    await queueRecord(userId, displayed[0]!.exercises[0]!.id, { weight: 45, reps: 8 });
    expect(count()).toBe(4);
  });
  it('未知回执不在云端场次上叠加同一场，后续未发送的新训练仍计频', async () => {
    await queueExercise(userId, exercise, null);
    await queueRecord(userId, displayed[0]!.exercises[0]!.id, { weight: 40, reps: 5 });
    mocks.sync.mockRejectedValueOnce(new axios.AxiosError('lost', 'ERR_NETWORK'));
    await syncOfflineTraining(userId, true);
    const reference = [{ exerciseId: 7, workoutCount: 4, lastCompletedAt: '' }];
    expect(pendingExerciseFrequency(userId, reference)[0]!.workoutCount).toBe(4);
    await queueExercise(userId, exercise, null);
    await queueRecord(userId, displayed[1]!.exercises[0]!.id, { weight: 35, reps: 6 });
    expect(pendingExerciseFrequency(userId, reference)[0]!.workoutCount).toBe(5);
  });
  it('多场离线记录发出后网络中断不会合并为一场，原批次确认后采用云端场次', async () => {
    for (const reps of [8, 6]) {
      await queueExercise(userId, exercise, null);
      await queueRecord(userId, displayed.at(-1)!.exercises[0]!.id, { weight: 45, reps });
    }
    const receipt = server(offlineRecoverySnapshot(userId).operations);
    mocks.sync.mockRejectedValueOnce(new axios.AxiosError('lost', 'ERR_NETWORK')).mockResolvedValueOnce(receipt);
    mocks.get.mockImplementation(async id => receipt.workouts.find(w => w.id === id));
    await syncOfflineTraining(userId, true);
    expect(pendingExerciseFrequency(userId, [])[0]!.workoutCount).toBe(2);
    const cloud = [{ exerciseId: 7, workoutCount: 2, lastCompletedAt: new Date().toISOString() }];
    expect(pendingExerciseFrequency(userId, cloud)[0]!.workoutCount).toBe(2);
    await syncOfflineTraining(userId, true);
    expect(mocks.sync.mock.calls[1]).toEqual(mocks.sync.mock.calls[0]);
    expect(offlineRecoverySnapshot(userId).operations).toHaveLength(0);
    expect(pendingExerciseFrequency(userId, cloud)).toBe(cloud);
  });
  it('覆盖升级离线目录补器械元数据，不改变待上传操作或批次', async () => {
    const name = `js_training_offline_v1:${userId}`;
    const state = { exercises: [exercise], workouts: [], operations: [], batch: null, ids: {} };
    data.set(name, JSON.stringify(state));
    await loadOfflineTraining(userId);
    expect(offlineRecoverySnapshot(userId).exercises[0].equipment).toBe('杠铃');
    expect(offlineRecoverySnapshot(userId).operations).toEqual([]);
    expect(JSON.parse(data.get(name)!)).toEqual({ ...state, exercises: [{ ...exercise, equipment: '杠铃' }] });
  });
  it('跨午夜离线训练继续可见可结束，次日清理仍保留 pending', async () => {
    vi.useFakeTimers();
    try {
      vi.stubGlobal('navigator', { onLine: false });
      vi.setSystemTime(new Date(2026, 9, 3, 23, 59, 50));
      await queueExercise(userId, exercise, null);
      const w = displayed[0]!, entryId = w.exercises[0]!.id;
      vi.setSystemTime(new Date(2026, 9, 4, 0, 0, 10));
      await loadOfflineTraining(userId);
      await rememberWorkouts(userId, []);
      await queueRecord(userId, entryId, { weight: 80, reps: 8 });
      expect(displayed.map(w => w.id)).toEqual([w.id]);
      expect(displayed[0]!.exercises[0]!.sets).toHaveLength(1);
      await queueFinish(userId, w.id);
      expect(displayed[0]!.finishedAt).not.toBeNull();
      vi.setSystemTime(new Date(2026, 9, 5));
      await loadOfflineTraining(userId);
      expect(offlineRecoverySnapshot(userId).operations).toHaveLength(4);
      expect(offlineRecoverySnapshot(userId).workouts).toHaveLength(1);
    } finally { vi.useRealTimers(); }
  });
  it('跨日快照按 ID 替换不重复，定点 404 保留待同步组', async () => {
    const yesterday = new Date(); yesterday.setDate(yesterday.getDate() - 1);
    const w: WorkoutDTO = { id: 10, startedAt: yesterday.toISOString(), finishedAt: null, exercises: [{ id: 20, workoutId: 10, exerciseId: 7, order: 1, exercise, sets: [] }] };
    await rememberWorkouts(userId, [w]);
    await rememberWorkouts(userId, [w]);
    expect(displayed).toHaveLength(1);
    await queueRecord(userId, 20, { weight: 80, reps: 8 });
    await rememberWorkouts(userId, [], undefined, [10]);
    expect(displayed[0]!.exercises[0]!.sets).toHaveLength(1);
    expect(offlineRecoverySnapshot(userId).operations).toHaveLength(1);
  });
  it.each([false, true])('服务端先提交、响应丢失=%s：切页读取并继续录入不叠加已提交组', async lost => {
    const w: WorkoutDTO = { id: 10, startedAt: new Date(Date.now() - 10000).toISOString(), finishedAt: null, exercises: [{ id: 20, workoutId: 10, exerciseId: 7, order: 1, exercise, sets: [] }] };
    await rememberWorkouts(userId, [w]);
    await queueRecord(userId, 20, { weight: 80, reps: 8 });
    let release!: (result: TrainingSyncResult) => void;
    let reject!: (error: Error) => void;
    mocks.sync.mockImplementationOnce(() => new Promise((resolve, fail) => { release = resolve; reject = fail; }));
    const pending = syncOfflineTraining(userId, true);
    await vi.waitFor(() => expect(mocks.sync).toHaveBeenCalledTimes(1));
    const batch = offlineRecoverySnapshot(userId).batch!;
    const op = batch.operations[0]!;
    if (op.kind !== 'set') throw new Error('expected set');
    const committed: WorkoutDTO = { ...w, exercises: [{ ...w.exercises[0]!, sets: [{ id: 30, workoutExerciseId: 20, weight: 80, reps: 8, setNumber: 1, completedAt: op.completedAt }] }] };
    const result = { ids: { [op.localId]: 30 }, workouts: [committed] };
    if (lost) { reject(new axios.AxiosError('lost', 'ERR_NETWORK')); await pending; }
    await loadOfflineTraining(userId);
    expect(await rememberWorkouts(userId, [committed])).toBe(false);
    await queueRecord(userId, 20, { weight: 80, reps: 8 }); // 相同内容也是真实的新组，不按内容去重。
    expect(displayed[0]!.exercises[0]!.sets).toHaveLength(2);
    expect(offlineRecoverySnapshot(userId).batch).toEqual(batch);
    if (lost) {
      mocks.sync.mockResolvedValueOnce(result); mocks.get.mockResolvedValueOnce(committed);
      await syncOfflineTraining(userId, true);
      expect(mocks.sync.mock.calls[1]).toEqual(mocks.sync.mock.calls[0]);
    } else { release(result); await pending; }
    expect(displayed[0]!.exercises[0]!.sets.map(s => s.id > 0)).toEqual([true, false]);
    expect(offlineRecoverySnapshot(userId).operations).toHaveLength(1);
    expect(offlineRecoverySnapshot(userId).batch).toBeNull();
  });
  it('首次创建的未知批次不能被 GET 正 ID 复制成另一份训练', async () => {
    await queueExercise(userId, exercise, null);
    await queueRecord(userId, displayed[0]!.exercises[0]!.id, { weight: 80, reps: 8 });
    mocks.sync.mockRejectedValueOnce(new axios.AxiosError('lost', 'ERR_NETWORK'));
    await syncOfflineTraining(userId, true);
    const before = offlineRecoverySnapshot(userId), committed = server(before.batch!.operations);
    await rememberWorkouts(userId, committed.workouts);
    expect(displayed).toHaveLength(1);
    expect(offlineRecoverySnapshot(userId)).toEqual(before);
  });
  it('原生恢复后使用内存快照，成功流程只写三次且目录未变时零写', async () => {
    mocks.native = true; mocks.read.mockClear(); mocks.write.mockClear();
    await queueExercise(userId, exercise, null);
    await syncOfflineTraining(userId, true);
    expect(mocks.read).not.toHaveBeenCalled();
    expect(mocks.write).toHaveBeenCalledTimes(3); // 本机操作、冻结并标记尝试、确认响应。
    await rememberExercises(userId, [exercise]); // 首次完整目录标记需要落盘，随后相同目录零写。
    mocks.write.mockClear();
    await rememberExercises(userId, [exercise]); await rememberWorkouts(userId, displayed);
    expect(mocks.write).not.toHaveBeenCalled();
  });
  it('清理一万条无引用映射，辅助批次状态不发布重复完整训练', async () => {
    await queueExercise(userId, exercise, null);
    const value = offlineRecoverySnapshot(userId);
    value.ids = Object.fromEntries(Array.from({ length: 10000 }, (_, i) => [String(-i - 1000000), i + 10000]));
    data.set(`js_training_offline_v1:${userId}`, JSON.stringify(value));
    await loadOfflineTraining(userId);
    expect(Object.keys(offlineRecoverySnapshot(userId).ids)).toHaveLength(0);
    const publications = vi.fn(); bindOfflineWorkouts(publications);
    await syncOfflineTraining(userId, true);
    expect(publications).toHaveBeenCalledTimes(1); // 仅确认后的真正编号变化。
    expect(Object.keys(offlineRecoverySnapshot(userId).ids)).toHaveLength(2);
  });
  it('重建冲突只复制未确认操作，迟到的保存回执存在时不复制第二份', async () => {
    await queueExercise(userId, exercise, null);
    const entryId = displayed[0]!.exercises[0]!.id;
    await queueRecord(userId, entryId, { weight: 80, reps: 8 });
    mocks.sync.mockRejectedValueOnce(new axios.AxiosError('ended', undefined, undefined, undefined, { status: 409 } as any));
    await syncOfflineTraining(userId, true);
    expect(useOfflineStatus.getState().blocked).toBe(true);
    const original = offlineRecoverySnapshot(userId);
    await recoverOfflineTraining(userId, { mode: 'new', replacements: { 7: exercise }, resetTime: false, verifiedExpired: false });
    const rebuilt = offlineRecoverySnapshot(userId);
    expect(rebuilt.batch).toBeNull(); expect(rebuilt.backups?.[0].operations).toEqual(original.operations);
    expect(displayed[0]!.exercises[0]!.sets.map(s => [s.weight, s.reps])).toEqual([[80, 8]]);
    expect(rebuilt.operations[0]).not.toEqual(original.operations[0]);
    mocks.sync.mockRejectedValueOnce(new axios.AxiosError('lost', 'ERR_NETWORK'));
    await syncOfflineTraining(userId, true);
    const pending = offlineRecoverySnapshot(userId);
    const saved = server(pending.batch!.operations);
    mocks.resolve.mockResolvedValueOnce({ status: 'saved', result: saved });
    mocks.get.mockResolvedValueOnce(saved.workouts[0]);
    await recoverOfflineTraining(userId, { mode: 'new', replacements: {}, resetTime: false, verifiedExpired: false });
    expect(offlineRecoverySnapshot(userId).operations).toEqual([]);
    expect(offlineRecoverySnapshot(userId).backups).toHaveLength(1);
  });
  it('重建前后本机写盘失败保留原凭据；补记原训练使用明确标识', async () => {
    const w = { id: 10, startedAt: new Date(Date.now() - 10000).toISOString(), finishedAt: null, exercises: [{ id: 20, workoutId: 10, exerciseId: 7, order: 1, exercise, sets: [] }] };
    await rememberWorkouts(userId, [w]);
    await queueRecord(userId, 20, { weight: 80, reps: 8 });
    mocks.sync.mockRejectedValueOnce(new axios.AxiosError('ended', undefined, undefined, undefined, { status: 409 } as any));
    await syncOfflineTraining(userId, true);
    mocks.get.mockResolvedValue({ ...w, finishedAt: new Date().toISOString() });
    const before = offlineRecoverySnapshot(userId);
    mocks.write.mockRejectedValueOnce(new Error('disk full'));
    await expect(recoverOfflineTraining(userId, { mode: 'supplement', replacements: {}, resetTime: false, verifiedExpired: false })).rejects.toThrow('disk full');
    expect(offlineRecoverySnapshot(userId)).toEqual(before);
    await recoverOfflineTraining(userId, { mode: 'supplement', replacements: {}, resetTime: false, verifiedExpired: false });
    expect(offlineRecoverySnapshot(userId).operations[0]).toMatchObject({ kind: 'set', supplement: true, entryId: 20, weight: 80, reps: 8 });
  });
  it('他端删除整份训练后，待同步组的本机名称仍保留供另存', async () => {
    await queueExercise(userId, exercise, null);
    const e = displayed[0]!.exercises[0]!;
    mocks.sync.mockRejectedValueOnce(new axios.AxiosError('lost', 'ERR_NETWORK'));
    await syncOfflineTraining(userId, true);
    await queueRecord(userId, e.id, { weight: 80, reps: 8 });
    const batch = offlineRecoverySnapshot(userId).batch!;
    mocks.sync.mockResolvedValueOnce(server(batch.operations));
    mocks.get.mockRejectedValueOnce(new axios.AxiosError('deleted', undefined, undefined, undefined, { status: 404 } as any));
    await syncOfflineTraining(userId, true);
    expect(displayed[0]!.exercises[0]!.exercise.name).toBe('深蹲');
    expect(displayed[0]!.exercises[0]!.sets.map(s => s.reps)).toEqual([8]);
  });
  it('结束与添加并发时新动作创建新训练，旧组件普通录入被拒绝，显式补记仍可用', async () => {
    await queueExercise(userId, exercise, null);
    const w = displayed[0]!, e = w.exercises[0]!;
    await Promise.all([queueFinish(userId, w.id), queueExercise(userId, exercise, w.id)]);
    expect(displayed).toHaveLength(2); expect(displayed[0]!.finishedAt).not.toBeNull();
    expect(displayed[1]!.finishedAt).toBeNull(); expect(displayed[1]!.exercises).toHaveLength(1);
    await expect(queueRecord(userId, e.id, { weight: 80, reps: 8 })).rejects.toThrow('开启补记');
    await queueRecord(userId, e.id, { weight: 80, reps: 8 }, true);
    expect(displayed[0]!.exercises[0]!.sets).toHaveLength(1);
  });
  it('设备时钟逆序不生成待同步记录', async () => {
    await queueExercise(userId, exercise, null);
    const w = displayed[0]!, e = w.exercises[0]!;
    vi.spyOn(Date, 'now').mockReturnValue(Date.parse(w.startedAt) - 1);
    await expect(queueRecord(userId, e.id, { weight: 80, reps: 8 })).rejects.toThrow('设备时间');
    await expect(queueFinish(userId, w.id)).rejects.toThrow('设备时间');
    expect(useOfflineStatus.getState().pending).toBe(2);
  });
  it('断网添加动作、连续记录多组和结束训练立即落盘，零网络等待', async () => {
    vi.stubGlobal('navigator', { onLine: false });
    await queueExercise(userId, exercise, null);
    const w = displayed[0]!, e = w.exercises[0]!;
    await queueRecord(userId, e.id, { weight: 80, reps: 10 }); await queueRecord(userId, e.id, { weight: 80, reps: 9 });
    await queueExercise(userId, exercise, w.id); await queueFinish(userId, w.id);
    expect(displayed[0]!.exercises).toHaveLength(2);
    expect(displayed[0]!.exercises[0]!.sets.map(s => s.reps)).toEqual([10, 9]);
    expect(displayed[0]!.finishedAt).not.toBeNull();
    await syncOfflineTraining(userId, true);
    expect(mocks.sync).not.toHaveBeenCalled();
    expect(JSON.parse(data.get(`js_training_offline_v1:${userId}`)!).operations).toHaveLength(6);
  });
  it('服务器回读尚无新记录时，本机动作和组仍显示', async () => {
    await queueExercise(userId, exercise, null); await queueRecord(userId, displayed[0]!.exercises[0]!.id, { weight: 80, reps: 10 });
    await rememberWorkouts(userId, []);
    expect(displayed[0]!.exercises[0]!.sets).toHaveLength(1);
  });
  it('批次网络未返回时继续录入；响应原子映射标识且保留后来新增记录', async () => {
    await queueExercise(userId, exercise, null);
    const oldWorkoutId = displayed[0]!.id, oldEntryId = displayed[0]!.exercises[0]!.id;
    let release!: (result: TrainingSyncResult) => void;
    mocks.sync.mockImplementationOnce(() => new Promise(resolve => { release = resolve; }));
    const syncing = syncOfflineTraining(userId, true);
    await vi.waitFor(() => expect(mocks.sync).toHaveBeenCalledTimes(1));
    await queueRecord(userId, oldEntryId, { weight: 80, reps: 10 }); await queueRecord(userId, oldEntryId, { weight: 80, reps: 9 });
    const result = server(mocks.sync.mock.calls[0]![0]); release(result); await syncing;
    expect(displayed[0]!.id).toBeGreaterThan(0); expect(displayed[0]!.exercises[0]!.sets).toHaveLength(2);
    // React 事件携带旧标识的极短窗口也能继续保存。
    await queueExercise(userId, exercise, oldWorkoutId); await queueRecord(userId, oldEntryId, { weight: 75, reps: 8 });
    expect(displayed[0]!.exercises[0]!.sets).toHaveLength(3); expect(displayed[0]!.exercises).toHaveLength(2);
    const persisted = JSON.parse(data.get(`js_training_offline_v1:${userId}`)!);
    expect(persisted.operations.filter((op: TrainingSyncOperation) => op.kind === 'set').every((op: any) => op.entryId === result.ids[oldEntryId])).toBe(true);
  });
  it('响应丢失后重试复用完全相同批次，恢复当前详情，不重启计时或复活已删除记录', async () => {
    await queueExercise(userId, exercise, null); await queueRecord(userId, displayed[0]!.exercises[0]!.id, { weight: 80, reps: 10 });
    const network = new axios.AxiosError('lost', 'ERR_NETWORK'); mocks.sync.mockRejectedValueOnce(network);
    await syncOfflineTraining(userId, true);
    const first = structuredClone(mocks.sync.mock.calls[0]);
    const receipt = server(first[0]);
    mocks.sync.mockResolvedValueOnce(receipt); mocks.get.mockResolvedValueOnce({ ...receipt.workouts[0], exercises: [] });
    await loadOfflineTraining(userId); await syncOfflineTraining(userId, true);
    expect(mocks.sync.mock.calls[1]).toEqual(first); expect(displayed[0]!.exercises).toEqual([]);
    expect(useOfflineStatus.getState().pending).toBe(0);
  });
  it('本机写盘失败不显示保存成功、不发送新操作', async () => {
    mocks.write.mockRejectedValueOnce(new Error('disk full'));
    await expect(queueExercise(userId, exercise, null)).rejects.toThrow('disk full');
    expect(displayed).toEqual([]); expect(mocks.sync).not.toHaveBeenCalled(); expect(data.size).toBe(0);
  });
  it('过期未知批次只查回执，绝不再次 POST', async () => {
    await queueExercise(userId, exercise, null); mocks.sync.mockRejectedValueOnce(new axios.AxiosError('lost', 'ERR_NETWORK'));
    await syncOfflineTraining(userId, true);
    const now = Date.now(); vi.spyOn(Date, 'now').mockReturnValue(now + 7 * 86400000);
    await syncOfflineTraining(userId, true);
    expect(mocks.receipt).toHaveBeenCalledTimes(1); expect(mocks.sync).toHaveBeenCalledTimes(1);
    expect(useOfflineStatus.getState().pending).toBe(2); expect(useOfflineStatus.getState().error).toContain('安全同步期限');
  });
  it('同账号新世代等待旧任务后自动继续核对，不耗尽恢复调度机会', async () => {
    vi.useFakeTimers();
    try {
      await queueExercise(userId, exercise, null); await queueFinish(userId, displayed[0]!.id);
      let release!: (value: TrainingSyncResult) => void;
      mocks.sync.mockImplementationOnce(() => new Promise(done => { release = done; }));
      const old = syncOfflineTraining(userId, true); await vi.waitFor(() => expect(release).toBeTypeOf('function'));
      const result = server(offlineRecoverySnapshot(userId).batch!.operations);
      advanceSession(); await loadOfflineTraining(userId); const restored = syncOfflineTraining(userId);
      await vi.advanceTimersByTimeAsync(1); expect(mocks.sync).toHaveBeenCalledTimes(1);
      mocks.sync.mockResolvedValue(result); mocks.get.mockResolvedValue(result.workouts[0]);
      release(result); await old; await restored; await vi.advanceTimersByTimeAsync(10);
      expect(mocks.sync).toHaveBeenCalledTimes(2); expect(offlineRecoverySnapshot(userId).operations).toEqual([]);
    } finally { vi.useRealTimers(); }
  });
  it('切换账号后旧同步响应不进入新账号视图，旧凭据仍在原账号磁盘', async () => {
    await queueExercise(userId, exercise, null);
    let before: WorkoutDTO[] = [];
    mocks.sync.mockImplementationOnce(async ops => { before = displayed; advanceSession(); return server(ops); });
    await syncOfflineTraining(userId, true);
    expect(displayed).toBe(before); expect(useOfflineStatus.getState().pending).toBe(0);
    expect(JSON.parse(data.get(`js_training_offline_v1:${userId}`)!).batch).not.toBeNull();
  });
});

describe('离线改错：改写未发出的本机队列', () => {
  async function offlineSets() {
    vi.stubGlobal('navigator', { onLine: false });
    await queueExercise(userId, exercise, null);
    const entryId = displayed[0]!.exercises[0]!.id;
    await queueRecord(userId, entryId, { weight: 80, reps: 8 }); await queueRecord(userId, entryId, { weight: 85, reps: 6 });
    const [first, second] = displayed[0]!.exercises[0]!.sets;
    return { entryId, first: first!, second: second! };
  }
  it('离线修改与删除立即生效，联网后只同步改后的内容', async () => {
    const { first, second } = await offlineSets();
    await editQueuedRecord(userId, first.id, { weight: 82.5, reps: 7 });
    await deleteQueuedSet(userId, second.id);
    expect(displayed[0]!.exercises[0]!.sets.map(s => [s.weight, s.reps])).toEqual([[82.5, 7]]);
    expect(useOfflineStatus.getState().pending).toBe(3);
    vi.stubGlobal('navigator', { onLine: true });
    await syncOfflineTraining(userId, true);
    const sent = mocks.sync.mock.calls[0]![0] as TrainingSyncOperation[];
    expect(sent.filter(op => op.kind === 'set').map(op => op.kind === 'set' && [op.weight, op.reps])).toEqual([[82.5, 7]]);
    expect(mocks.sync).toHaveBeenCalledOnce(); expect(useOfflineStatus.getState().pending).toBe(0);
  });
  it('已发出未确认批次中的组不可改写，其后的新组仍可修改', async () => {
    const { entryId, first } = await offlineSets();
    vi.stubGlobal('navigator', { onLine: true });
    mocks.sync.mockRejectedValueOnce(new axios.AxiosError('timeout', 'ECONNABORTED'));
    await syncOfflineTraining(userId, true);
    const before = JSON.stringify(offlineRecoverySnapshot(userId).batch);
    await expect(editQueuedRecord(userId, first.id, { weight: 90, reps: 5 })).rejects.toThrow('正在同步');
    await expect(deleteQueuedSet(userId, first.id)).rejects.toThrow('正在同步');
    expect(JSON.stringify(offlineRecoverySnapshot(userId).batch)).toBe(before);
    await queueRecord(userId, entryId, { weight: 60, reps: 12 });
    const later = displayed[0]!.exercises[0]!.sets.at(-1)!;
    await editQueuedRecord(userId, later.id, { weight: 62.5, reps: 12 });
    expect(offlineRecoverySnapshot(userId).operations.at(-1)).toMatchObject({ weight: 62.5, reps: 12 });
  });
  it('删除本机新加的动作连同为它新开的训练，一并撤销不留空训练', async () => {
    const { entryId } = await offlineSets();
    await deleteQueuedExercise(userId, entryId);
    expect(displayed).toEqual([]); expect(useOfflineStatus.getState().pending).toBe(0);
    vi.stubGlobal('navigator', { onLine: true });
    await syncOfflineTraining(userId, true);
    expect(mocks.sync).not.toHaveBeenCalled();
  });
  it('删除动作时保留同一训练里其他动作和训练本身', async () => {
    const { entryId } = await offlineSets();
    await queueExercise(userId, { ...exercise, id: 8, name: '卧推' }, displayed[0]!.id);
    await deleteQueuedExercise(userId, entryId);
    expect(displayed[0]!.exercises.map(e => e.exerciseId)).toEqual([8]);
    expect(offlineRecoverySnapshot(userId).operations.map(op => op.kind)).toEqual(['workout', 'exercise']);
  });
});

describe('结束优先与15分钟保底同步', () => {
  it('网络、429和503按15/30/60秒退避并封顶，始终重发原批次，成功后停止', async () => {
    vi.useFakeTimers();
    try {
      await queueExercise(userId, exercise, null);
      for (const status of [undefined, 429, 503, 503]) {
        mocks.sync.mockRejectedValueOnce({ isAxiosError: true, message: 'retry', response: status ? { status } : undefined });
      }
      mocks.get.mockImplementation(async id => ({ id, startedAt: new Date().toISOString(), finishedAt: null, exercises: [] }));
      await syncOfflineTraining(userId, true);
      let calls = 1;
      for (const delay of [15000, 30000, 60000, 60000]) {
        await vi.advanceTimersByTimeAsync(delay - 1);
        expect(mocks.sync).toHaveBeenCalledTimes(calls);
        await vi.advanceTimersByTimeAsync(1);
        expect(mocks.sync).toHaveBeenCalledTimes(++calls);
        expect(mocks.sync.mock.calls.at(-1)).toEqual(mocks.sync.mock.calls[0]);
      }
      expect(offlineRecoverySnapshot(userId).batch).toBeNull();
      expect(vi.getTimerCount()).toBe(0);
    } finally { vi.useRealTimers(); }
  });
  it('映射先于正ID训练投影发布，动作换编号时不触发缺失参考补读', async () => {
    await queueExercise(userId, exercise, null);
    const oldEntry = displayed[0]!.exercises[0]!.id;
    const mappings: number[] = [];
    bindOfflineWorkouts(rows => {
      displayed = rows;
      if (rows[0]?.id && rows[0].id > 0) mappings.push(useOfflineStatus.getState().remap[String(oldEntry)]!);
    });
    await syncOfflineTraining(userId, true);
    expect(mappings).toEqual([displayed[0]!.exercises[0]!.id]);
    expect(mappings[0]).toBeGreaterThan(0);
  });
  it('连续记组、恢复入口与本机编辑不提前上传；达到首次pending期限才发送一次', async () => {
    vi.useFakeTimers();
    try {
      await queueExercise(userId, exercise, null);
      const e = displayed[0]!.exercises[0]!;
      await queueRecord(userId, e.id, { weight: 80, reps: 8 });
      const first = offlineRecoverySnapshot(userId).pendingSince;
      await vi.advanceTimersByTimeAsync(TRAINING_CHECKPOINT_MS - 1);
      await queueRecord(userId, e.id, { weight: 85, reps: 8 });
      await loadOfflineTraining(userId); await syncOfflineTraining(userId);
      expect(offlineRecoverySnapshot(userId).pendingSince).toEqual(first);
      expect(mocks.sync).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      expect(mocks.sync).toHaveBeenCalledTimes(1);
      expect(mocks.sync.mock.calls[0]![0].map((op: TrainingSyncOperation) => op.kind)).toEqual(['workout', 'exercise', 'set', 'set']);
      expect(offlineRecoverySnapshot(userId).operations).toHaveLength(0);
      expect(vi.getTimerCount()).toBe(0);
    } finally { vi.useRealTimers(); }
  });
  it('重开恢复原期限，成功后下一次新组开启新周期，编号映射不延长当前期限', async () => {
    vi.useFakeTimers();
    try {
      await queueExercise(userId, exercise, null);
      await vi.advanceTimersByTimeAsync(10 * 60_000);
      advanceSession(); await loadOfflineTraining(userId); await syncOfflineTraining(userId);
      expect(mocks.sync).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(5 * 60_000);
      expect(mocks.sync).toHaveBeenCalledTimes(1);
      await queueRecord(userId, displayed[0]!.exercises[0]!.id, { weight: 85, reps: 8 });
      await vi.advanceTimersByTimeAsync(TRAINING_CHECKPOINT_MS - 1);
      expect(mocks.sync).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(1);
      expect(mocks.sync).toHaveBeenCalledTimes(2);
      expect(offlineRecoverySnapshot(userId).operations).toHaveLength(0);
    } finally { vi.useRealTimers(); }
  });
  it('结束只上传对应训练，不把队列中另一场新训练提前传走', async () => {
    vi.useFakeTimers();
    try {
      await queueExercise(userId, exercise, null);
      const unfinished = displayed[0]!.id;
      await queueExercise(userId, exercise, null);
      const finished = displayed[1]!.id;
      await queueRecord(userId, displayed[1]!.exercises[0]!.id, { weight: 80, reps: 8 });
      await queueFinish(userId, finished);
      await vi.advanceTimersByTimeAsync(0);
      expect(mocks.sync).toHaveBeenCalledTimes(1);
      expect(mocks.sync.mock.calls[0]![0]).not.toContainEqual(expect.objectContaining({ kind: 'workout', localId: unfinished }));
      expect(offlineRecoverySnapshot(userId).operations).toHaveLength(2);
      expect(displayed.find(w => w.id === unfinished)?.finishedAt).toBeNull();
      await syncOfflineTraining(userId);
      expect(mocks.sync).toHaveBeenCalledTimes(1);
    } finally { vi.useRealTimers(); }
  });
  it.each([false, true])('超过50项保持批次上限，结束或手动同步均连续传完，manual=%s', async manual => {
    vi.useFakeTimers();
    try {
      await queueExercise(userId, exercise, null);
      const w = displayed[0]!, id = w.exercises[0]!.id;
      for (let i = 0; i < 61; i++) await queueRecord(userId, id, { weight: 80, reps: 8 });
      if (manual) await syncOfflineTraining(userId, true); else await queueFinish(userId, w.id);
      await vi.advanceTimersByTimeAsync(150);
      expect(mocks.sync).toHaveBeenCalledTimes(2);
      expect(mocks.sync.mock.calls.map(call => call[0].length)).toEqual([50, manual ? 13 : 14]);
      expect(displayed[0]!.exercises[0]!.sets).toHaveLength(61);
      expect(displayed[0]!.exercises[0]!.sets.every(s => s.id > 0)).toBe(true);
      expect(offlineRecoverySnapshot(userId).operations).toHaveLength(0);
      expect(vi.getTimerCount()).toBe(0);
    } finally { vi.useRealTimers(); }
  });
  it('离线结束仍落盘；联网恢复立即上传，不等待保底时间', async () => {
    vi.useFakeTimers();
    try {
      vi.stubGlobal('navigator', { onLine: false });
      await queueExercise(userId, exercise, null); await queueFinish(userId, displayed[0]!.id);
      await syncOfflineTraining(userId); expect(mocks.sync).not.toHaveBeenCalled();
      vi.stubGlobal('navigator', { onLine: true }); await syncOfflineTraining(userId);
      expect(mocks.sync).toHaveBeenCalledTimes(1);
      expect(displayed[0]!.finishedAt).not.toBeNull();
    } finally { vi.useRealTimers(); }
  });
});

it('用户确认另存重建后立即同步，不让恢复后的新训练重新等待15分钟', async () => {
  vi.useFakeTimers();
  try {
    await queueExercise(userId, exercise, null); await queueRecord(userId, displayed[0]!.exercises[0]!.id, { weight: 80, reps: 8 });
    mocks.sync.mockRejectedValueOnce(new axios.AxiosError('conflict', undefined, undefined, undefined, { status: 409 } as any));
    await syncOfflineTraining(userId, true);
    expect(useOfflineStatus.getState().blocked).toBe(true);
    await recoverOfflineTraining(userId, { mode: 'new', replacements: { 7: exercise }, resetTime: true, verifiedExpired: false });
    await vi.advanceTimersByTimeAsync(100);
    expect(mocks.sync).toHaveBeenCalledTimes(2);
    expect(offlineRecoverySnapshot(userId).operations).toHaveLength(0);
    expect(displayed[0]!.exercises[0]!.sets).toHaveLength(1);
  } finally { vi.useRealTimers(); }
});
