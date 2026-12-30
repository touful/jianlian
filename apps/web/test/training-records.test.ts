import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { recordError, cardioPace, recordLabel, recordVolume, type TrainingSyncOperation, type TrainingSyncResult, type WorkoutDTO } from '@jiansheng/shared';
const mocks = vi.hoisted(() => ({ data: new Map<string, string>(), sync: vi.fn(), get: vi.fn(), writes: 0, fail: false }));
vi.mock('../src/lib/platform', () => ({ isNative: () => true }));
vi.mock('../src/lib/training-persistence', () => ({ readTrainingStorage: async (k: string) => mocks.data.get(k) ?? null, writeTrainingStorage: async (k: string, v: string) => { mocks.writes++; if (mocks.fail) throw new Error('disk full'); mocks.data.set(k, v); }, remapTrainingDrafts: vi.fn(), SAFE_RETRY_MS: 6 * 86400000 }));
vi.mock('../src/api', () => ({ apiGetWorkout: mocks.get, apiSyncTraining: mocks.sync, apiTrainingSyncReceipt: vi.fn(), apiResolveTrainingSync: vi.fn(), publishWorkout: vi.fn(), publishTodayWorkouts: vi.fn() }));
vi.mock('../src/api/client', () => ({ apiErrorMessage: (e: Error) => e.message }));
vi.mock('../src/api/operation', () => ({ forgetOperation: vi.fn() }));
import { changeTiming, currentTiming, timingSeconds, loadOfflineTraining, offlineRecoverySnapshot, queueExercise, queueRecord, queueFinish, syncOfflineTraining, editQueuedRecord, deleteQueuedSet, rememberWorkouts, bindOfflineWorkouts } from '../src/lib/offline-training';
import { advanceSession } from '../src/lib/session-boundary';
import { formatDayTraining } from '../src/lib/history-export';
import { parseRecordDraft, recordDraft } from '../src/lib/record-draft';
const plank = { id: 7, name: '平板支撑', category: '核心' as const, equipment: '自重' as const, recordMode: 'timed' as const, isSystem: true, restSeconds: null, createdAt: '', updatedAt: '' };
const user = 99801;
beforeEach(async () => { advanceSession(); vi.useFakeTimers(); vi.setSystemTime(new Date('2026-10-18T10:00:00Z')); vi.stubGlobal('navigator', { onLine: false }); mocks.data.clear(); mocks.writes = 0; mocks.fail = false; vi.clearAllMocks(); await loadOfflineTraining(user); });
afterEach(() => { advanceSession(); vi.useRealTimers(); vi.unstubAllGlobals(); });
async function entry() { await queueExercise(user, plank, null); return offlineRecoverySnapshot(user).workouts[0].exercises[0].id; }
it('实际40秒＝20秒+暂停30秒+20秒；重开保留，tick零写，完成原子消耗且不重复', async () => {
  const id = await entry(); await changeTiming(user, id, 'start', { weight: null, setRole: 'work', targetSeconds: 40 });
  const start = currentTiming(user, id)!; const writes = mocks.writes;
  await vi.advanceTimersByTimeAsync(20000); expect(timingSeconds(start)).toBe(20); expect(mocks.writes).toBe(writes);
  await changeTiming(user, id, 'pause'); await vi.advanceTimersByTimeAsync(30000); expect(timingSeconds(currentTiming(user, id)!)).toBe(20);
  advanceSession(); await loadOfflineTraining(user); await changeTiming(user, id, 'resume'); await vi.advanceTimersByTimeAsync(20000);
  const token = currentTiming(user, id)!.token; expect(timingSeconds(currentTiming(user, id)!)).toBe(40);
  await expect(queueFinish(user, offlineRecoverySnapshot(user).workouts[0].id)).rejects.toThrow('未完成计时');
  const fields = { recordType: 'timed' as const, weight: null, reps: null, durationSeconds: 40 };
  await Promise.allSettled([queueRecord(user, id, fields, false, token), queueRecord(user, id, fields, false, token)]);
  expect(currentTiming(user, id)).toBeUndefined(); const state = offlineRecoverySnapshot(user); expect(state.workouts[0].exercises[0].sets).toHaveLength(1);
  expect(state.workouts[0].exercises[0].sets[0]).toMatchObject({ durationSeconds: 40, reps: null, setRole: 'work' });
  expect(formatDayTraining('2026-10-18', state.workouts)).toContain('40秒'); expect(recordVolume(state.workouts[0].exercises[0].sets[0])).toBe(0);
  await editQueuedRecord(user, state.workouts[0].exercises[0].sets[0].id, { durationSeconds: 45 }); expect(offlineRecoverySnapshot(user).workouts[0].exercises[0].sets[0].durationSeconds).toBe(45);
});
it('完成写盘失败保留计时，重试不丢不重复；不能把秒填reps', async () => {
  const id = await entry(); await changeTiming(user, id, 'start', { weight: 5, setRole: null, targetSeconds: null }); await vi.advanceTimersByTimeAsync(40000);
  const t = currentTiming(user, id)!; mocks.fail = true;
  await expect(queueRecord(user, id, { recordType: 'timed', weight: 5, reps: null }, false, t.token)).rejects.toThrow('disk full');
  expect(currentTiming(user, id)).toEqual(t); expect(offlineRecoverySnapshot(user).workouts[0].exercises[0].sets).toEqual([]);
  mocks.fail = false; await queueRecord(user, id, { recordType: 'timed', weight: 5, reps: null }, false, t.token);
  expect(recordError({ recordType: 'timed', weight: null, reps: 40, durationSeconds: 40 })).toBeTruthy();
});
it('旧未知批次升级不补字段或改指纹，历史0kg×1仍是次数', async () => {
  const id = await entry(); const old = { kind: 'set', localId: -999, entryId: id, weight: 0, reps: 1, completedAt: new Date().toISOString(), supplement: false };
  const state = offlineRecoverySnapshot(user); state.operations.push(old as TrainingSyncOperation); state.workouts[0].exercises[0].sets.push({ id: -999, workoutExerciseId: id, weight: 0, reps: 1, setNumber: 1, completedAt: old.completedAt });
  state.batch = { key: crypto.randomUUID(), createdAt: Date.now(), count: state.operations.length, operations: structuredClone(state.operations), attempted: true };
  const before = JSON.stringify(state.batch); mocks.data.set(`js_training_offline_v1:${user}`, JSON.stringify(state)); advanceSession(); await loadOfflineTraining(user);
  expect(JSON.stringify(offlineRecoverySnapshot(user).batch)).toBe(before); expect(recordLabel(offlineRecoverySnapshot(user).workouts[0].exercises[0].sets[0])).toContain('记录重量 0 kg（含义未知） × 1 次');
});
it('计时中同步换号与删除兄弟动作不冻结旧整份训练', async () => {
  const id = await entry(); await changeTiming(user, id, 'start', { weight: null, setRole: null, targetSeconds: null });
  const old = offlineRecoverySnapshot(user).workouts[0]; const remote: WorkoutDTO = { ...old, id: 1, exercises: [{ ...old.exercises[0], id: 2, workoutId: 1 }] };
  mocks.sync.mockResolvedValue({ ids: { [old.id]: 1, [id]: 2 }, workouts: [remote] });
  vi.stubGlobal('navigator', { onLine: true }); await syncOfflineTraining(user, true); vi.stubGlobal('navigator', { onLine: false });
  expect(currentTiming(user, id)).toMatchObject({ entryId: 2, workoutId: 1 });
  await vi.advanceTimersByTimeAsync(40000); await queueRecord(user, id, { recordType: 'timed', weight: null, reps: null }, false, currentTiming(user, id)!.token);
  expect(offlineRecoverySnapshot(user).operations.at(-1)).toMatchObject({ entryId: 2, durationSeconds: 40 });
});
it('相同有氧真实记录两次产生不同操作，已消费手动意图不能重复', async () => {
  const id = await entry(); const fields = { recordType: 'cardio' as const, weight: null, reps: null, cardioType: 'running' as const, durationSeconds: 4500, distanceMeters: 9500 };
  const intent = crypto.randomUUID(); await queueRecord(user, id, fields, false, undefined, intent);
  await expect(queueRecord(user, id, fields, false, undefined, intent)).rejects.toThrow('已保存');
  await queueRecord(user, id, fields, false, undefined, crypto.randomUUID());
  const sets = offlineRecoverySnapshot(user).operations.filter(op => op.kind === 'set'); expect(sets).toHaveLength(2); expect(sets[0].localId).not.toBe(sets[1].localId);
});
it('损坏timing不清空原数据，空token不得绕过完成去重', async () => {
  const id = await entry(); await changeTiming(user, id, 'start', { weight: null, setRole: null, targetSeconds: null });
  const saved = offlineRecoverySnapshot(user); saved.timings![String(id)].token = '';
  const raw = JSON.stringify(saved); mocks.data.set(`js_training_offline_v1:${user}`, raw); advanceSession();
  await expect(loadOfflineTraining(user)).rejects.toThrow('损坏'); expect(mocks.data.get(`js_training_offline_v1:${user}`)).toBe(raw);
});
it('截断/空值/字段不合格的离线快照统一报损坏文案并给出字段，不覆盖原数据', async () => {
  const id = await entry(); await changeTiming(user, id, 'start', { weight: null, setRole: null, targetSeconds: null });
  const saved = offlineRecoverySnapshot(user);
  const cases: Array<[string, string]> = [[JSON.stringify(saved).slice(0, 40), 'json'], ['null', 'root'],
    [JSON.stringify({ ...saved, operations: [{ kind: 'bogus' }] }), 'operations'],
    [JSON.stringify({ ...saved, timings: { [String(id)]: { ...saved.timings![String(id)], token: '' } } }), 'timings']];
  for (const [raw, field] of cases) {
    mocks.data.set(`js_training_offline_v1:${user}`, raw); advanceSession();
    const error = await loadOfflineTraining(user).then(() => null, (e: Error) => e);
    expect(error?.message).toBe('本机离线记录损坏，请保留应用数据后联系维护者');
    expect(String(error?.cause)).toContain(field);
    expect(mocks.data.get(`js_training_offline_v1:${user}`)).toBe(raw);
  }
});
it('跑步9.5公里75分的单位/配速正确，无距离椭圆机无配速，实际间歇不从计划生成', () => {
  const run = parseRecordDraft({ ...recordDraft(), minutes: '15', hours: '1', seconds: '0', distance: '9.5' }, 'cardio', 'running');
  expect(run).toMatchObject({ durationSeconds: 4500, distanceMeters: 9500, reps: null, weight: null }); expect(cardioPace(run)).toContain('7分54秒');
  const elliptical = parseRecordDraft({ ...recordDraft(), minutes: '30' }, 'cardio', 'elliptical'); expect(cardioPace(elliptical)).toBeNull();
  expect(recordError({ ...run, durationSeconds: 720, rounds: 4, workSeconds: 60, recoverySeconds: 120 })).toBeNull();
  expect(recordError({ ...run, durationSeconds: 600, rounds: 4, workSeconds: 60, recoverySeconds: 120 })).toBeTruthy();
});
it('陈旧暂停/继续/取消不得触碰同动作的新计时', async () => {
  const id = await entry(); await changeTiming(user, id, 'start', { weight: null, setRole: null, targetSeconds: null });
  const old = currentTiming(user, id)!.token;
  await vi.advanceTimersByTimeAsync(40000); await queueRecord(user, id, { recordType: 'timed', weight: null, reps: null }, false, old);
  await changeTiming(user, id, 'start', { weight: null, setRole: null, targetSeconds: null });
  const next = currentTiming(user, id)!;
  for (const action of ['pause', 'resume', 'cancel'] as const) await expect(changeTiming(user, id, action, undefined, old)).rejects.toThrow('变化');
  expect(currentTiming(user, id)).toEqual(next);
});
it('跨日他端结束仍保留计时处理视图，取消后自然退出今日投影', async () => {
  const id = await entry(); await changeTiming(user, id, 'start', { weight: null, setRole: null, targetSeconds: null });
  const old = offlineRecoverySnapshot(user).workouts[0];
  mocks.sync.mockResolvedValue({ ids: { [old.id]: 1, [id]: 2 }, workouts: [{ ...old, id: 1, exercises: [{ ...old.exercises[0], id: 2, workoutId: 1 }] }] });
  vi.stubGlobal('navigator', { onLine: true }); await syncOfflineTraining(user, true); vi.stubGlobal('navigator', { onLine: false });
  const remote = { ...offlineRecoverySnapshot(user).workouts[0], finishedAt: new Date().toISOString() };
  await vi.advanceTimersByTimeAsync(86400000); const sink = vi.fn(); bindOfflineWorkouts(sink);
  await rememberWorkouts(user, [remote], '2026-10-19', [1]);
  expect(sink.mock.calls.at(-1)?.[0].map((w: WorkoutDTO) => w.id)).toEqual([1]);
  await changeTiming(user, 2, 'cancel', undefined, currentTiming(user, 2)!.token);
  expect(sink.mock.calls.at(-1)?.[0]).toEqual([]); expect(currentTiming(user, 2)).toBeUndefined(); bindOfflineWorkouts(() => {});
});
it('仅角色/RIR修改保留完整类型与RIR0，删除仍从同一队列处理', async () => {
  const id = await entry(); await queueRecord(user, id, { recordType: 'reps', weight: 40, reps: 8, setRole: 'warmup' });
  const row = offlineRecoverySnapshot(user).workouts[0].exercises[0].sets[0]; await editQueuedRecord(user, row.id, { setRole: 'work', rir: 0 });
  expect(offlineRecoverySnapshot(user).workouts[0].exercises[0].sets[0]).toMatchObject({ setRole: 'work', rir: 0, weight: 40 });
  await deleteQueuedSet(user, row.id); expect(offlineRecoverySnapshot(user).workouts[0].exercises[0].sets).toEqual([]);
});
