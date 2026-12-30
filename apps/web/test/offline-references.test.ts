import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { WorkoutDTO } from '@jiansheng/shared';
const storage = vi.hoisted(() => {
  const data = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => data.set(key, value), removeItem: (key: string) => data.delete(key) });
  return data;
});
const api = vi.hoisted(() => ({ me: vi.fn(), exercise: vi.fn() }));
vi.mock('../src/api', () => ({ apiUpdateMe: api.me, apiUpdateExercise: api.exercise }));
import { advanceSession } from '../src/lib/session-boundary';
import { cachedSchedule, localPrevious, rememberPrevious, rememberSchedule, rememberTrained } from '../src/lib/training-reference';
import { activateSettingsSync, flushPendingSettings, queueDefaultRest, queueExerciseRest, readPendingSettings, withPendingDefault, withPendingRest } from '../src/lib/pending-settings';

const exercise = { id: 7, name: '深蹲', category: '腿' as const, isSystem: true, restSeconds: null, createdAt: '', updatedAt: '' };
function workout(id: number, startedAt: string, sets: Array<[number, number]>, entryId = id * 10): WorkoutDTO {
  return { id, startedAt, finishedAt: null, exercises: [{ id: entryId, workoutId: id, exerciseId: 7, exercise, order: 1,
    sets: sets.map(([weight, reps], i) => ({ id: entryId * 10 + i, workoutExerciseId: entryId, weight, reps, setNumber: i + 1, completedAt: startedAt })) }] };
}
const network = () => Object.assign(new Error('offline'), { isAxiosError: true, code: 'ERR_NETWORK' });
const rejected = (status: number) => Object.assign(new Error('rejected'), { isAxiosError: true, response: { status } });
beforeEach(() => { advanceSession(); storage.clear(); vi.resetAllMocks(); });

describe('离线训练参考', () => {
  it('新加动作用服务器最近一次；本次训练本身不算“上次”', () => {
    rememberTrained(1, [{ exerciseId: 7, lastCompletedAt: '', latest: { workoutId: 50, startedAt: '2026-10-01T10:00:00.000Z', sets: [{ weight: 60, reps: 8 }] } }]);
    const current = workout(-1, '2026-10-05T10:00:00.000Z', [], -2);
    expect(localPrevious(1, { id: -2, exerciseId: 7, workoutId: -1 }, [current])).toEqual({ startedAt: '2026-10-01T10:00:00.000Z', sets: [{ weight: 60, reps: 8 }] });
    rememberTrained(1, [{ exerciseId: 7, lastCompletedAt: '', latest: { workoutId: 60, startedAt: '2026-10-05T09:00:00.000Z', sets: [{ weight: 70, reps: 5 }] } }]);
    const synced = workout(60, '2026-10-05T09:00:00.000Z', [[70, 5]]);
    expect(localPrevious(1, { id: 600, exerciseId: 7, workoutId: 60 }, [synced])).toBeUndefined();
    rememberPrevious(1, { 600: null }, [600]);
    expect(localPrevious(1, { id: 601, exerciseId: 7, workoutId: 60 }, [synced])).toBeNull();
  });
  it('今天更早的训练比服务器旧记录更近时优先；晚于本次的训练不参与', () => {
    rememberTrained(1, [{ exerciseId: 7, lastCompletedAt: '', latest: { workoutId: 50, startedAt: '2026-10-01T10:00:00.000Z', sets: [{ weight: 60, reps: 8 }] } }]);
    const earlier = workout(-3, '2026-10-05T08:00:00.000Z', [[65, 6], [65, 5]]);
    const current = workout(-1, '2026-10-05T10:00:00.000Z', [], -2);
    const later = workout(-5, '2026-10-05T12:00:00.000Z', [[99, 1]]);
    expect(localPrevious(1, { id: -2, exerciseId: 7, workoutId: -1 }, [earlier, current, later])?.sets).toMatchObject([{ weight: 65, reps: 6 }, { weight: 65, reps: 5 }]);
  });
  it('已存的条目服务器结果优先，包括“没有上次”；只保留当前条目', () => {
    rememberTrained(1, [{ exerciseId: 7, lastCompletedAt: '', latest: { workoutId: 50, startedAt: '2026-10-01T10:00:00.000Z', sets: [{ weight: 60, reps: 8 }] } }]);
    rememberPrevious(1, { 100: null, 200: { startedAt: '2026-09-01T00:00:00.000Z', sets: [{ weight: 40, reps: 10 }] } }, [100, 200]);
    rememberPrevious(1, {}, [200]);
    advanceSession();
    expect(localPrevious(1, { id: 200, exerciseId: 7, workoutId: 20 }, [])?.sets).toEqual([{ weight: 40, reps: 10 }]);
    expect(localPrevious(1, { id: 100, exerciseId: 7, workoutId: 10 }, [])).toMatchObject({ sets: [{ weight: 60, reps: 8 }] });
    rememberPrevious(1, { 100: null }, [100]);
    expect(localPrevious(1, { id: 100, exerciseId: 7, workoutId: 10 }, [])).toBeNull();
  });
  it('同一次训练再加同一动作：沿用该训练里同一动作已存的“上次”', () => {
    rememberTrained(1, [{ exerciseId: 7, lastCompletedAt: '', latest: { workoutId: 60, startedAt: '2026-10-05T09:00:00.000Z', sets: [{ weight: 70, reps: 5 }] } }]);
    rememberPrevious(1, { 600: { startedAt: '2026-10-01T10:00:00.000Z', sets: [{ weight: 60, reps: 8 }] } }, [600]);
    const current = workout(60, '2026-10-05T09:00:00.000Z', [[70, 5]]);
    current.exercises.push({ ...current.exercises[0]!, id: -9, order: 2, sets: [] });
    expect(localPrevious(1, { id: -9, exerciseId: 7, workoutId: 60 }, [current])?.sets).toEqual([{ weight: 60, reps: 8 }]);
  });
  it('今日计划按日期缓存，跨日不复用；损坏数据当作没有参考', () => {
    rememberSchedule(1, '2026-10-05', null);
    expect(cachedSchedule(1, '2026-10-05')).toEqual({ value: null });
    expect(cachedSchedule(1, '2026-10-06')).toBeNull();
    storage.set('js_training_refs_v1:2', '{broken');
    expect(cachedSchedule(2, '2026-10-05')).toBeNull();
  });
});

describe('断网修改休息时长', () => {
  const user = { id: 1, username: 'u', email: null, defaultRestSeconds: 90, createdAt: '' };
  it('本机先生效并覆盖服务器旧值；联网补发成功后清除', async () => {
    queueExerciseRest(1, 7, 150); queueDefaultRest(1, 120);
    expect(withPendingRest(1, [exercise, { ...exercise, id: 8 }]).map(e => e.restSeconds)).toEqual([150, null]);
    expect(withPendingDefault(user).defaultRestSeconds).toBe(120);
    api.me.mockResolvedValue({ ...user, defaultRestSeconds: 120 }); api.exercise.mockResolvedValue({ ...exercise, restSeconds: 150 });
    const onUser = vi.fn();
    await flushPendingSettings(1, onUser);
    expect(api.me).toHaveBeenCalledWith({ defaultRestSeconds: 120 }); expect(api.exercise).toHaveBeenCalledWith(7, { restSeconds: 150 }, expect.objectContaining({ key: expect.any(String), createdAt: expect.any(Number) }));
    expect(onUser).toHaveBeenCalledOnce();
    expect(readPendingSettings(1)).toEqual({ exerciseRest: {} }); expect(storage.has('js_pending_settings_v1:1')).toBe(false);
  });
  it('断网补发失败保留；服务器明确拒绝的项放弃，不阻塞其余项', async () => {
    queueExerciseRest(1, 7, 150); queueExerciseRest(1, 8, 60);
    api.exercise.mockRejectedValueOnce(network());
    await flushPendingSettings(1, vi.fn());
    expect(readPendingSettings(1).exerciseRest).toEqual({ 7: 150, 8: 60 });
    api.exercise.mockRejectedValueOnce(rejected(404)).mockResolvedValueOnce({});
    await flushPendingSettings(1, vi.fn());
    expect(readPendingSettings(1).exerciseRest).toEqual({});
  });
  it('补发期间又改了同一项：原请求确认后继续发送最新值', async () => {
    queueExerciseRest(1, 7, 150);
    api.exercise.mockImplementationOnce(async () => { queueExerciseRest(1, 7, 180); return {}; });
    await flushPendingSettings(1, vi.fn());
    expect(api.exercise.mock.calls.map(call => call[1])).toEqual([{ restSeconds: 150 }, { restSeconds: 180 }]);
    expect(readPendingSettings(1).exerciseRest).toEqual({});
  });
  it('离线旧设置失败后，在线新选择替换旧队列，不回退到旧值', async () => {
    queueDefaultRest(1, 120); queueExerciseRest(1, 7, 150);
    api.me.mockRejectedValueOnce(network()); await flushPendingSettings(1);
    queueDefaultRest(1, 180); queueExerciseRest(1, 7, 180);
    api.me.mockResolvedValue({ ...user, defaultRestSeconds: 180 }); api.exercise.mockResolvedValue({ ...exercise, restSeconds: 180 });
    await flushPendingSettings(1);
    expect(api.me.mock.calls.map(call => call[0])).toEqual([{ defaultRestSeconds: 120 }, { defaultRestSeconds: 180 }]);
    expect(api.exercise).toHaveBeenCalledExactlyOnceWith(7, { restSeconds: 180 }, expect.objectContaining({ key: expect.any(String), createdAt: expect.any(Number) }));
    expect(withPendingDefault({ ...user, defaultRestSeconds: 180 }).defaultRestSeconds).toBe(180);
  });
  it('前台失败按15秒重试，成功清空后停止；账号边界取消后续重试', async () => {
    vi.useFakeTimers();
    const stop = activateSettingsSync(1, vi.fn());
    try {
      api.me.mockRejectedValueOnce(network()).mockResolvedValue({ ...user, defaultRestSeconds: 120 });
      queueDefaultRest(1, 120); await vi.advanceTimersByTimeAsync(300);
      expect(api.me).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(15_000); expect(api.me).toHaveBeenCalledTimes(2);
      await vi.advanceTimersByTimeAsync(120_000); expect(api.me).toHaveBeenCalledTimes(2);
      queueDefaultRest(1, 180); advanceSession(); await vi.advanceTimersByTimeAsync(120_000);
      expect(api.me).toHaveBeenCalledTimes(2); expect(readPendingSettings(1).defaultRest).toBe(180);
    } finally { stop(); vi.useRealTimers(); }
  });
  it('写盘失败抛出，不能声称已保留等待补发', () => {
    const spy = vi.spyOn(localStorage, 'setItem').mockImplementationOnce(() => { throw new Error('disk full'); });
    try { expect(() => queueDefaultRest(1, 120)).toThrow('disk full'); } finally { spy.mockRestore(); }
    expect(readPendingSettings(1).defaultRest).toBeUndefined();
  });
});
