import { beforeEach, describe, expect, it, vi } from 'vitest';

const storage = new Map<string, string>();
const secure = new Map<string, string>();
const native = { value: false };
vi.stubGlobal('localStorage', {
  getItem: (key: string) => storage.get(key) ?? null,
  setItem: (key: string, value: string) => { storage.set(key, value); },
  removeItem: (key: string) => { storage.delete(key); },
});
vi.stubGlobal('BroadcastChannel', undefined);
vi.mock('@capacitor/core', () => ({ registerPlugin: vi.fn(() => ({})), Capacitor: { isNativePlatform: () => native.value } }));
vi.mock('@aparajita/capacitor-secure-storage', () => ({ SecureStorage: {
  get: vi.fn(async (key: string) => secure.get(key) ?? null),
  set: vi.fn(async (key: string, value: string) => { secure.set(key, value); }),
  remove: vi.fn(async (key: string) => secure.delete(key)),
} }));

const user = { id: 1, username: 'client-test', email: null, defaultRestSeconds: 90, createdAt: new Date().toISOString() };
const tokens = { user, accessToken: 'access-new', refreshToken: 'refresh-new' };

beforeEach(() => { vi.resetModules(); vi.clearAllMocks(); storage.clear(); secure.clear(); native.value = false; });

describe('浏览器与原生持久登录及身份边界', () => {
  it('新增组网络失败重试沿用标识，成功后的下一组使用新标识', async () => {
    const { http } = await import('../src/api/client');
    const { operation } = await import('../src/api/operation');
    const keys: unknown[] = [];
    http.defaults.adapter = async config => {
      keys.push(config.headers['x-operation-id']);
      if (keys.length === 1) throw new Error('响应丢失');
      return { data: {}, status: 200, statusText: 'OK', headers: {}, config };
    };
    await expect(operation('/api/workout-sets', { reps: 10 })).rejects.toThrow();
    await operation('/api/workout-sets', { reps: 10 });
    await operation('/api/workout-sets', { reps: 10 });
    expect(keys[0]).toBe(keys[1]);
    expect(keys[1]).not.toBe(keys[2]);
  });

  it('保存组直接合并服务器响应，不依赖后续 GET', async () => {
    const { http } = await import('../src/api/client');
    const { useWorkoutStore } = await import('../src/stores/workout');
    const saved = { id: 9, workoutExerciseId: 2, weight: 60, reps: 8, setNumber: 1, completedAt: '' };
    const adapter = vi.fn(async config => {
      if (config.method === 'get') throw new Error('列表不可达');
      return { data: { set: saved }, status: 201, statusText: 'OK', headers: {}, config };
    });
    http.defaults.adapter = adapter;
    useWorkoutStore.setState({ workouts: [{ id: 1, startedAt: '', finishedAt: null,
      exercises: [{ id: 2, workoutId: 1, exerciseId: 3, order: 1, exercise: {} as any, sets: [] }] }] });
    const { apiAddWorkoutSet } = await import('../src/api');
    useWorkoutStore.getState().acceptSet(await apiAddWorkoutSet(2, 60, 8, 1));
    expect(adapter).toHaveBeenCalledTimes(1);
    expect(useWorkoutStore.getState().workouts[0]?.exercises[0]?.sets).toEqual([saved]);
  });

  it('写入期间发出的旧列表响应不得覆盖已保存组', async () => {
    const { http } = await import('../src/api/client');
    const { useWorkoutStore } = await import('../src/stores/workout');
    let release!: () => void;
    let started!: () => void;
    const ready = new Promise<void>(resolve => { started = resolve; });
    const old = { id: 1, startedAt: '', finishedAt: null,
      exercises: [{ id: 2, workoutId: 1, exerciseId: 3, order: 1, exercise: {} as any, sets: [] }] };
    useWorkoutStore.setState({ workouts: [old] });
    http.defaults.adapter = async config => {
      if (config.method === 'get') {
        started(); await new Promise<void>(resolve => { release = resolve; });
        return { data: { workouts: [old] }, status: 200, statusText: 'OK', headers: {}, config };
      }
      return { data: { set: { id: 9, workoutExerciseId: 2, weight: 60, reps: 8, setNumber: 1 } }, status: 201, statusText: 'OK', headers: {}, config };
    };
    const loading = useWorkoutStore.getState().load();
    await ready;
    const { apiAddWorkoutSet } = await import('../src/api');
    useWorkoutStore.getState().acceptSet(await apiAddWorkoutSet(2, 60, 8, 1));
    release(); await expect(loading).rejects.toMatchObject({ name: 'CanceledError' });
    expect(useWorkoutStore.getState().workouts[0]?.exercises[0]?.sets).toHaveLength(1);
  });
  it('Web 不在 JS 持久化 Refresh Token，原生写入安全存储并跨模块重载恢复', async () => {
    let platform = await import('../../web/src/lib/platform');
    await platform.saveRefreshToken('web-secret');
    expect(await platform.loadRefreshToken()).toBeNull();
    expect([...storage.values()]).not.toContain('web-secret');
    native.value = true;
    await platform.saveRefreshToken('native-secret');
    vi.resetModules();
    platform = await import('../../web/src/lib/platform');
    expect(await platform.loadRefreshToken()).toBe('native-secret');
    await platform.clearRefreshToken();
    expect(await platform.loadRefreshToken()).toBeNull();
  });

  it('原生安全存储写失败必须可见，不得降级成内存登录', async () => {
    native.value = true;
    const { SecureStorage } = await import('@aparajita/capacitor-secure-storage');
    vi.mocked(SecureStorage.set).mockRejectedValueOnce(new Error('存储不可用'));
    const { saveRefreshToken } = await import('../../web/src/lib/platform');
    await expect(saveRefreshToken('secret')).rejects.toThrow('存储不可用');
  });

  it('改密使用 PUT 并经过 Authorization 拦截器', async () => {
    const { http, setAccessToken } = await import('../../web/src/api/client');
    setAccessToken('access-test');
    const adapter = vi.fn(async (config) => ({ data: tokens, status: 200, statusText: 'OK', headers: {}, config }));
    http.defaults.adapter = adapter;
    const { apiChangePassword } = await import('../../web/src/api');
    await apiChangePassword({ oldPassword: 'old-password', newPassword: 'new-password' });
    expect(adapter.mock.calls[0]![0]).toMatchObject({ method: 'put', url: '/api/auth/password' });
    expect(adapter.mock.calls[0]![0].headers.authorization).toBe('Bearer access-test');
  });

  it('原生退出携带安全存储令牌，不依赖 Cookie', async () => {
    native.value = true;
    secure.set('js_rt', 'native-token');
    const axios = (await import('axios')).default;
    const post = vi.spyOn(axios, 'post').mockResolvedValue({ data: { success: true } });
    const { apiLogout } = await import('../../web/src/api');
    await apiLogout();
    expect(post).toHaveBeenCalledWith('/api/auth/logout', { refreshToken: 'native-token' }, expect.objectContaining({ withCredentials: false }));
    post.mockRestore();
  });

  it('网络故障不触发会话失效，重试复用请求标识并完成静默恢复', async () => {
    const axios = (await import('axios')).default;
    const post = vi.spyOn(axios, 'post').mockRejectedValueOnce(new Error('断网')).mockResolvedValueOnce({ data: tokens });
    const client = await import('../../web/src/api/client');
    const expired = vi.fn();
    client.registerSessionExpiredHandler(expired);
    await expect(client.refreshSession()).rejects.toThrow('断网');
    const pending = storage.get('js_refresh_pending');
    expect(pending).toBeTruthy();
    expect(expired).not.toHaveBeenCalled();
    await client.refreshSession();
    expect(post.mock.calls[0]![2]!.headers).toEqual(post.mock.calls[1]![2]!.headers);
    expect(storage.get('js_refresh_pending')).toBeUndefined();
    expect(client.getAccessToken()).toBe(tokens.accessToken);
    post.mockRestore();
  });

  it('并发刷新单飞，401 才触发身份失效', async () => {
    const axios = (await import('axios')).default;
    const post = vi.spyOn(axios, 'post').mockResolvedValueOnce({ data: tokens });
    const client = await import('../../web/src/api/client');
    await Promise.all([client.refreshSession(), client.refreshSession(), client.refreshSession()]);
    expect(post).toHaveBeenCalledTimes(1);
    const expired = vi.fn();
    client.registerSessionExpiredHandler(expired);
    post.mockRejectedValueOnce({ isAxiosError: true, response: { status: 401 } });
    await expect(client.refreshSession()).rejects.toBeTruthy();
    expect(expired).toHaveBeenCalledOnce();
    post.mockRestore();
  });

  it('切账号后清训练缓存且旧响应不能写回', async () => {
    const client = await import('../../web/src/api/client');
    const { useWorkoutStore } = await import('../../web/src/stores/workout');
    const { advanceSession } = await import('../../web/src/lib/session-boundary');
    let resolve!: (value: any) => void;
    client.http.defaults.adapter = (config) => new Promise((done) => { resolve = (data) => done({ data, status: 200, statusText: 'OK', headers: {}, config }); });
    const pending = useWorkoutStore.getState().load();
    await vi.waitFor(() => expect(resolve).toBeTypeOf('function'));
    useWorkoutStore.setState({ workouts: [{ id: 7 }] as any, activeWorkoutId: 7 });
    advanceSession();
    resolve({ workouts: [{ id: 7, finishedAt: null }] });
    await expect(pending).rejects.toBeTruthy();
    expect(useWorkoutStore.getState().workouts).toEqual([]);
    expect(useWorkoutStore.getState().activeWorkoutId).toBeNull();
  });

  it('无本机资料时启动断网显示可重试状态而不是清除长期凭据', async () => {
    const axios = (await import('axios')).default;
    const post = vi.spyOn(axios, 'post').mockRejectedValue(Object.assign(new Error('断网'), { isAxiosError: true, code: 'ERR_NETWORK' }));
    const { useAuthStore } = await import('../../web/src/stores/auth');
    await useAuthStore.getState().bootstrap();
    expect(useAuthStore.getState().status).toBe('offline');
    expect(storage.get('js_explicit_logout')).toBeUndefined();
    post.mockRestore();
  });

  it('有上次登录资料时断网冷启动直接进入本机训练，后台续期失败不退出', async () => {
    storage.set('js_last_user_v1', JSON.stringify(user));
    const axios = (await import('axios')).default;
    const post = vi.spyOn(axios, 'post').mockRejectedValue(Object.assign(new Error('断网'), { isAxiosError: true, code: 'ERR_NETWORK' }));
    const { useAuthStore } = await import('../../web/src/stores/auth');
    await useAuthStore.getState().bootstrap();
    expect(useAuthStore.getState()).toMatchObject({ status: 'authed', user: { id: 1, username: 'client-test' } });
    await vi.waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(useAuthStore.getState().status).toBe('authed');
    expect(storage.get('js_last_user_v1')).toBeTruthy();
    post.mockRestore();
  });

  it('原生加密存储没有刷新令牌时不使用本机资料直接进入', async () => {
    native.value = true;
    storage.set('js_last_user_v1', JSON.stringify(user));
    const axios = (await import('axios')).default;
    const post = vi.spyOn(axios, 'post').mockRejectedValue({ isAxiosError: true, response: { status: 401 } });
    const { useAuthStore } = await import('../../web/src/stores/auth');
    await useAuthStore.getState().bootstrap();
    expect(useAuthStore.getState().status).toBe('guest');
    expect(storage.get('js_last_user_v1')).toBeUndefined();
    post.mockRestore();
  });

  it('本机进入后续期被拒绝立即退出并清除本机资料，续期成功则刷新资料', async () => {
    storage.set('js_last_user_v1', JSON.stringify(user));
    const axios = (await import('axios')).default;
    const post = vi.spyOn(axios, 'post').mockResolvedValueOnce({ data: { ...tokens, user: { ...user, defaultRestSeconds: 120 } } });
    const { useAuthStore } = await import('../../web/src/stores/auth');
    await useAuthStore.getState().bootstrap();
    await vi.waitFor(() => expect(JSON.parse(storage.get('js_last_user_v1')!).defaultRestSeconds).toBe(120));
    expect(useAuthStore.getState().status).toBe('authed');
    post.mockRejectedValueOnce({ isAxiosError: true, response: { status: 401 } });
    const client = await import('../../web/src/api/client');
    client.setAccessToken(null);
    await expect(client.refreshSession()).rejects.toBeTruthy();
    expect(useAuthStore.getState().status).toBe('guest');
    expect(storage.get('js_last_user_v1')).toBeUndefined();
    post.mockRestore();
  });

  it('冷启动续期期间的读取等待新令牌，不先发出必然 401 的请求', async () => {
    const axios = (await import('axios')).default;
    let resolve!: (value: unknown) => void;
    const post = vi.spyOn(axios, 'post').mockImplementation(() => new Promise(done => { resolve = done; }));
    const client = await import('../../web/src/api/client');
    const headers: unknown[] = [];
    client.http.defaults.adapter = async config => { headers.push(config.headers.authorization); return { data: {}, status: 200, statusText: 'OK', headers: {}, config }; };
    const refresh = client.refreshSession();
    const read = client.http.get('/api/exercises');
    await vi.waitFor(() => expect(resolve).toBeTypeOf('function'));
    expect(headers).toEqual([]);
    resolve({ data: tokens });
    await refresh; await read;
    expect(headers).toEqual(['Bearer access-new']);
    // 断网后恢复：没有在途续期也先单飞续期，再带令牌发出读取。
    client.setAccessToken(null);
    post.mockResolvedValueOnce({ data: { ...tokens, accessToken: 'access-2' } });
    await Promise.all([client.http.get('/api/exercises'), client.http.get('/api/workouts')]);
    expect(post).toHaveBeenCalledTimes(2);
    expect(headers.slice(1)).toEqual(['Bearer access-2', 'Bearer access-2']);
    post.mockRestore();
  });

  it('原生退出清理失败仍阻止下次自动登录并显示错误', async () => {
    native.value = true;
    secure.set('js_rt', 'still-on-disk');
    const axios = (await import('axios')).default;
    const post = vi.spyOn(axios, 'post').mockRejectedValueOnce(new Error('断网'));
    const { SecureStorage } = await import('@aparajita/capacitor-secure-storage');
    vi.mocked(SecureStorage.remove).mockRejectedValueOnce(new Error('清理失败'));
    const { useAuthStore } = await import('../../web/src/stores/auth');
    await useAuthStore.getState().logout();
    expect(useAuthStore.getState().status).toBe('guest');
    expect(useAuthStore.getState().error).toContain('未完成');
    expect(storage.get('js_explicit_logout')).toBe('1');
    await useAuthStore.getState().bootstrap();
    expect(useAuthStore.getState().status).toBe('guest');
    post.mockRestore();
  });

  it('退出后即使旧刷新响应晚到也不恢复 Access Token', async () => {
    const axios = (await import('axios')).default;
    let resolve!: (value: unknown) => void;
    const post = vi.spyOn(axios, 'post').mockImplementation(() => new Promise((done) => { resolve = done; }));
    const client = await import('../../web/src/api/client');
    const { advanceSession } = await import('../../web/src/lib/session-boundary');
    const pending = client.refreshSession();
    await vi.waitFor(() => expect(resolve).toBeTypeOf('function'));
    advanceSession();
    resolve({ data: tokens });
    await expect(pending).rejects.toBeTruthy();
    expect(client.getAccessToken()).toBeNull();
    post.mockRestore();
  });
});
