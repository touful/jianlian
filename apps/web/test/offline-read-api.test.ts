// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import axios, { type InternalAxiosRequestConfig } from 'axios';
import type { ExerciseDTO, WorkoutDTO } from '@jiansheng/shared';
import { apiCreateExercise, apiDeleteExercise, apiGetWorkout, apiListExercises, apiTrainedExercises, apiUpdateExercise, publishWorkout, workoutsReadKey } from '../src/api';
import { http, setAccessToken } from '../src/api/client';
import { peekRead } from '../src/api/read-cache';
import { advanceSession } from '../src/lib/session-boundary';
import { cachedExercises, loadOfflineTraining, offlineRecoverySnapshot, queueExercise, rememberExercises, rememberWorkouts } from '../src/lib/offline-training';
import { rememberTrained } from '../src/lib/training-reference';
import { flushPendingSettings, queueDefaultRest, queueExerciseRest, readPendingSettings } from '../src/lib/pending-settings';
import { rememberedUser, rememberUser } from '../src/lib/platform';
import { loadDayTrainingExport } from '../src/lib/history-export';
import { localDayRange, toLocalDateKey } from '../src/lib/date';
import { useAuthStore } from '../src/stores/auth';
import { useWorkoutStore } from '../src/stores/workout';

const user = { id: 9051, username: 'OFFLINE_TEST_ONLY', email: null, defaultRestSeconds: 90, createdAt: '2026-10-01T00:00:00Z' };
const exercise: ExerciseDTO = { id: 7, name: '深蹲', category: '腿', equipment: '杠铃', isSystem: true, restSeconds: 90, createdAt: user.createdAt, updatedAt: user.createdAt };
let calls: string[];
const offline = (config: InternalAxiosRequestConfig) => new axios.AxiosError('offline', 'ERR_NETWORK', config);
function reply(config: InternalAxiosRequestConfig, data: unknown) { return { config, data, status: 200, statusText: 'OK', headers: {} }; }
function failStatus(status: number) {
  http.defaults.adapter = async config => { calls.push(config.url!); throw new axios.AxiosError('rejected', undefined, config, undefined, { ...reply(config, {}), status }); };
}
function failNetwork() {
  http.defaults.adapter = async config => { calls.push(config.url!); throw offline(config); };
}
async function reopen() {
  advanceSession(); useAuthStore.setState({ status: 'authed', user });
  setAccessToken('FAKE_TEST_ACCESS'); await loadOfflineTraining(user.id);
}
function workout(): WorkoutDTO {
  const at = new Date().toISOString();
  return { id: 10, startedAt: at, finishedAt: at, exercises: [{ id: 20, workoutId: 10, exerciseId: 7, exercise: { ...exercise, restSeconds: null }, order: 1,
    sets: [{ id: 30, workoutExerciseId: 20, weight: 80, reps: 8, setNumber: 1, completedAt: at }] }] };
}
beforeEach(async () => {
  advanceSession(); localStorage.clear(); calls = [];
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  vi.spyOn(axios, 'post').mockRejectedValue(new axios.AxiosError('offline refresh', 'ERR_NETWORK'));
  failNetwork(); await reopen();
  // 保证实际应用的store绑定已加载，不用mock替代离线读写路径。
  expect(useWorkoutStore.getState().loadedDay).not.toBeNull();
});
afterEach(() => { advanceSession(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('公共API复用同账号本机快照，严格核对不降级', () => {
  it('不必进入今天页：完整动作GET落盘，重开断网可读；force仍失败', async () => {
    http.defaults.adapter = async config => reply(config, { exercises: [exercise] });
    expect(await apiListExercises()).toEqual([exercise]);
    await reopen(); failNetwork();
    expect(await apiListExercises()).toEqual([exercise]);
    await expect(apiListExercises({ force: true })).rejects.toThrow('offline');
    expect(cachedExercises(user.id)).toEqual([exercise]);
  });
  it('没有完整目录时不把单条写响应/本机用过的动作当完整目录', async () => {
    http.defaults.adapter = async config => reply(config, { exercise });
    await apiCreateExercise({ name: exercise.name, category: exercise.category });
    await queueExercise(user.id, exercise, null);
    await reopen(); failNetwork();
    await expect(apiListExercises()).rejects.toThrow('offline');
    expect(offlineRecoverySnapshot(user.id).operations).toHaveLength(2);
  });
  it('创建、修改、删除确认均维护已有目录，旧队列和不可变内容不变', async () => {
    await rememberExercises(user.id, [exercise]); await queueExercise(user.id, exercise, null);
    const pending = offlineRecoverySnapshot(user.id).operations;
    const custom = { ...exercise, id: 8, name: '本机目录动作', isSystem: false };
    http.defaults.adapter = async config => reply(config, { exercise: config.method === 'post' ? custom : { ...exercise, name: '新名称', restSeconds: 150 } });
    await apiCreateExercise({ name: custom.name, category: custom.category });
    await apiUpdateExercise(7, { name: '新名称', restSeconds: 150 });
    await apiDeleteExercise(8);
    await reopen();
    expect(cachedExercises(user.id)).toEqual([{ ...exercise, name: '新名称', restSeconds: 150 }]);
    expect(offlineRecoverySnapshot(user.id).operations).toEqual(pending);
  });
  it('已成功取得的空练过目录也可持久复用；从未读取不能编造空成功', async () => {
    await expect(apiTrainedExercises()).rejects.toThrow('offline');
    http.defaults.adapter = async config => reply(config, { exercises: [] });
    expect(await apiTrainedExercises()).toEqual([]);
    await reopen(); failNetwork();
    expect(await apiTrainedExercises()).toEqual([]);
    await expect(apiTrainedExercises({ force: true })).rejects.toThrow('offline');
  });
  it('练过参考断网可读，正ID本机详情可读但不被publish升级为新鲜缓存', async () => {
    const w = workout(); await rememberWorkouts(user.id, [w]);
    rememberTrained(user.id, [{ exerciseId: 7, lastCompletedAt: w.startedAt }]);
    expect(await apiTrainedExercises()).toEqual([{ exerciseId: 7, lastCompletedAt: w.startedAt }]);
    const read = await apiGetWorkout(w.id); expect(read).toEqual(w);
    publishWorkout(read); expect(peekRead(`workout:${w.id}`)).toBeNull();
    await expect(apiGetWorkout(w.id, { force: true })).rejects.toThrow('offline');
    await expect(apiGetWorkout(w.id, { uncached: true })).rejects.toThrow('offline');
  });
  it.each([401, 403, 404, 409, 429, 500])('有快照也不掩盖HTTP%s明确失败', async status => {
    await rememberExercises(user.id, [exercise]); rememberTrained(user.id, []); await rememberWorkouts(user.id, [workout()]);
    // 拦截401的续期也必须拒绝，不能访问真实认证服务。
    failStatus(status);
    await expect(apiListExercises()).rejects.toBeTruthy();
    await expect(apiTrainedExercises()).rejects.toBeTruthy();
    await expect(apiGetWorkout(10)).rejects.toBeTruthy();
  });
  it('明确404后的详情不在下次断网/重开时复活；不删除待上传内容', async () => {
    const w = workout(); await rememberWorkouts(user.id, [w]);
    await queueExercise(user.id, exercise, null); const pending = offlineRecoverySnapshot(user.id).operations;
    publishWorkout(w);
    failStatus(404); await expect(apiGetWorkout(w.id, { uncached: true })).rejects.toBeTruthy();
    expect(peekRead(`workout:${w.id}`)).toBeNull();
    await rememberWorkouts(user.id, [w]); // 旧列表镜像不得解除已确认404。
    await reopen(); failNetwork(); await expect(apiGetWorkout(w.id)).rejects.toThrow('offline');
    expect(offlineRecoverySnapshot(user.id).operations).toEqual(pending);
    expect(offlineRecoverySnapshot(user.id).unavailableWorkouts).toContain(w.id);
  });
  it('取消和切账号不回退，另一个账号也不能读出原账号目录', async () => {
    await rememberExercises(user.id, [exercise]);
    const controller = new AbortController(); controller.abort();
    await expect(apiListExercises({ signal: controller.signal })).rejects.toBeTruthy();
    let reject!: (reason: unknown) => void;
    http.defaults.adapter = config => new Promise((_done, fail) => { reject = () => fail(offline(config)); });
    const pending = apiListExercises(); await vi.waitFor(() => expect(reject).toBeTypeOf('function'));
    advanceSession(); useAuthStore.setState({ user: { ...user, id: user.id + 1 } });
    reject(undefined); await expect(pending).rejects.toBeTruthy();
    setAccessToken('FAKE_NEXT_TEST_ACCESS'); await loadOfflineTraining(user.id + 1); failNetwork();
    await expect(apiListExercises()).rejects.toThrow('offline');
  });
  it('慢GET晚于动作修改：内存和持久目录均保留已确认新值', async () => {
    await rememberExercises(user.id, [exercise]);
    let resolve!: () => void;
    http.defaults.adapter = config => config.method === 'get' ? new Promise(done => { resolve = () => done(reply(config, { exercises: [exercise] })); })
      : Promise.resolve(reply(config, { exercise: { ...exercise, restSeconds: 150 } }));
    const reading = apiListExercises(); await vi.waitFor(() => expect(resolve).toBeTypeOf('function'));
    await apiUpdateExercise(7, { restSeconds: 150 }); resolve();
    expect((await reading)[0].restSeconds).toBe(150);
    await reopen(); expect(cachedExercises(user.id)[0].restSeconds).toBe(150);
  });
  it('页面延迟重存旧目录或离线回退结果不覆盖期间已确认的休息设置', async () => {
    http.defaults.adapter = async config => reply(config, { exercises: [exercise] });
    const oldList = await apiListExercises();
    http.defaults.adapter = async config => reply(config, { exercise: { ...exercise, restSeconds: 150 } });
    await apiUpdateExercise(7, { restSeconds: 150 }); await rememberExercises(user.id, oldList);
    expect(cachedExercises(user.id)[0].restSeconds).toBe(150);
    await reopen(); failNetwork(); const localList = await apiListExercises();
    http.defaults.adapter = async config => reply(config, { exercise: { ...exercise, restSeconds: 180 } });
    await apiUpdateExercise(7, { restSeconds: 180 }); await rememberExercises(user.id, localList);
    await reopen(); expect(cachedExercises(user.id)[0].restSeconds).toBe(180);
  });
  it('首次完整GET与写响应并发也保存完整目录，重开可读而不回旧值', async () => {
    let resolve!: () => void;
    http.defaults.adapter = config => config.method === 'get' ? new Promise(done => { resolve = () => done(reply(config, { exercises: [exercise] })); })
      : Promise.resolve(reply(config, { exercise: { ...exercise, restSeconds: 150 } }));
    const reading = apiListExercises(); await vi.waitFor(() => expect(resolve).toBeTypeOf('function'));
    await apiUpdateExercise(7, { restSeconds: 150 }); resolve();
    expect((await reading)[0].restSeconds).toBe(150);
    await reopen(); failNetwork(); expect((await apiListExercises())[0].restSeconds).toBe(150);
  });
  it('完整目录保存正在等本机锁时，后续写确认不丢目录完整性或其他动作', async () => {
    let release!: () => void; const gate = new Promise<void>(done => { release = done; }); let waiting = false;
    vi.stubGlobal('navigator', Object.create(navigator, { locks: { value: { request: async (_name: string, fn: () => Promise<unknown>) => {
      if (!waiting) { waiting = true; await gate; } return fn();
    } } } }));
    http.defaults.adapter = async config => reply(config, config.method === 'get' ? { exercises: [exercise, { ...exercise, id: 8 }] } : { exercise: { ...exercise, restSeconds: 150 } });
    const reading = apiListExercises(); await vi.waitFor(() => expect(waiting).toBe(true));
    const writing = apiUpdateExercise(7, { restSeconds: 150 });
    await vi.waitFor(() => expect(peekRead<ExerciseDTO[]>('exercises')?.value[0].restSeconds).toBe(150));
    release(); const [list] = await Promise.all([reading, writing]); expect(list[0].restSeconds).toBe(150);
    http.defaults.adapter = async config => reply(config, { exercise: { ...exercise, restSeconds: 180 } });
    await apiUpdateExercise(7, { restSeconds: 180 }); await rememberExercises(user.id, list);
    await reopen(); failNetwork(); expect((await apiListExercises()).map(row => [row.id, row.restSeconds])).toEqual([[7, 180], [8, 90]]);
    vi.unstubAllGlobals();
  });
  it('列表已交付但仍等待跨日详情时遇404，旧列表不得镜像或发布为新鲜详情', async () => {
    const w = workout(); const at = new Date(); at.setDate(at.getDate() - 1);
    const carried = { ...workout(), id: 11, startedAt: at.toISOString(), finishedAt: null, exercises: [] };
    await rememberWorkouts(user.id, [carried]); let release!: () => void;
    http.defaults.adapter = config => {
      if (config.url === '/api/workouts') return Promise.resolve(reply(config, { workouts: [w], nextCursor: null }));
      if (config.url === '/api/workouts/11') return new Promise(done => { release = () => done(reply(config, { workout: carried })); });
      throw new axios.AxiosError('deleted', undefined, config, undefined, { ...reply(config, {}), status: 404 });
    };
    const loading = useWorkoutStore.getState().load(); const { from, to } = localDayRange();
    await vi.waitFor(() => expect(peekRead(workoutsReadKey(from, to))).not.toBeNull());
    await expect(apiGetWorkout(10, { uncached: true })).rejects.toThrow('deleted'); release(); await loading;
    expect(peekRead('workout:10')).toBeNull();
    await reopen(); failNetwork(); await expect(apiGetWorkout(10)).rejects.toThrow('offline');
  });
  it('404墓碑写盘失败仍在当前会话拒绝回退，恢复写盘后可保存否定事实', async () => {
    const w = workout(); await rememberWorkouts(user.id, [w]);
    const original = localStorage.setItem.bind(localStorage);
    const write = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (name, value) {
      if (name === `js_training_offline_v1:${user.id}`) throw new Error('disk full'); original(name, value);
    });
    failStatus(404); await expect(apiGetWorkout(10, { uncached: true })).rejects.toBeTruthy();
    write.mockRestore(); failNetwork(); await expect(apiGetWorkout(10)).rejects.toThrow('offline');
    await rememberExercises(user.id, [exercise]); await reopen();
    await expect(apiGetWorkout(10)).rejects.toThrow('offline');
  });
  it('普通详情可以离线读，但当日导出仍明确降级本机范围', async () => {
    const w = workout(); await rememberWorkouts(user.id, [w]);
    expect(await apiGetWorkout(w.id)).toEqual(w);
    const localOnly = vi.fn();
    const text = await loadDayTrainingExport(user.id, toLocalDateKey(w.startedAt), new AbortController().signal, () => {}, localOnly);
    expect(localOnly).toHaveBeenCalledOnce(); expect(text).toContain('仅本机已保存记录');
  });
});

describe('确认设置的本机落盘顺序', () => {
  it('动作休息确认后重开仍为新值，pending才可清除', async () => {
    await rememberExercises(user.id, [exercise]); queueExerciseRest(user.id, 7, 150);
    vi.mocked(Object.getOwnPropertyDescriptor(navigator, 'onLine')!.get!).mockReturnValue(true);
    http.defaults.adapter = async config => reply(config, { exercise: { ...exercise, restSeconds: 150 } });
    await flushPendingSettings(user.id);
    expect(readPendingSettings(user.id).exerciseRest).toEqual({});
    await reopen(); expect(cachedExercises(user.id)[0].restSeconds).toBe(150);
  });
  it('动作确认后目录写失败保留原值和原意图，原标识重试可恢复', async () => {
    await rememberExercises(user.id, [exercise]); queueExerciseRest(user.id, 7, 150);
    const intent = readPendingSettings(user.id).exerciseIntents![7];
    vi.mocked(Object.getOwnPropertyDescriptor(navigator, 'onLine')!.get!).mockReturnValue(true);
    http.defaults.adapter = async config => reply(config, { exercise: { ...exercise, restSeconds: 150 } });
    const original = localStorage.setItem.bind(localStorage);
    const write = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (name, value) {
      if (name === `js_training_offline_v1:${user.id}`) throw new Error('disk full');
      original(name, value);
    });
    await flushPendingSettings(user.id);
    expect(readPendingSettings(user.id).exerciseIntents![7]).toEqual(intent);
    expect(readPendingSettings(user.id).exerciseRest[7]).toBe(150);
    write.mockRestore(); await flushPendingSettings(user.id); await reopen();
    expect(cachedExercises(user.id)[0].restSeconds).toBe(150);
  });
  it('默认设置确认资料写失败不清pending；离线bootstrap应用最新待补发值', async () => {
    rememberUser(user); queueDefaultRest(user.id, 120);
    vi.mocked(Object.getOwnPropertyDescriptor(navigator, 'onLine')!.get!).mockReturnValue(true);
    http.defaults.adapter = async config => reply(config, { user: { ...user, defaultRestSeconds: 120 } });
    const original = localStorage.setItem.bind(localStorage);
    const write = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (name, value) {
      if (name === 'js_last_user_v1') throw new Error('disk full'); original(name, value);
    });
    await flushPendingSettings(user.id); expect(readPendingSettings(user.id).defaultRest).toBe(120);
    write.mockRestore(); useAuthStore.setState({ status: 'loading', user: null });
    await useAuthStore.getState().bootstrap(); expect(useAuthStore.getState().user?.defaultRestSeconds).toBe(120);
    await flushPendingSettings(user.id);
    expect(rememberedUser()?.defaultRestSeconds).toBe(120); expect(readPendingSettings(user.id).defaultRest).toBeUndefined();
  });
  it('损坏pending不被新选择或同步静默覆盖', async () => {
    const name = `js_pending_settings_v1:${user.id}`; localStorage.setItem(name, '{broken');
    expect(() => queueExerciseRest(user.id, 7, 150)).toThrow();
    await flushPendingSettings(user.id); expect(localStorage.getItem(name)).toBe('{broken'); expect(calls).toEqual([]);
  });
});
