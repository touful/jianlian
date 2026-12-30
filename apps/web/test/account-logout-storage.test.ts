// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { UserDTO } from '@jiansheng/shared';

const mocks = vi.hoisted(() => ({ logout: vi.fn(), me: vi.fn(), remove: vi.fn(), restClear: vi.fn(async () => {}), token: null as string | null }));
vi.mock('../src/lib/rest-notifications', () => ({ clearRestNotifications: mocks.restClear }));
vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => true } }));
vi.mock('@aparajita/capacitor-secure-storage', () => ({ SecureStorage: {
  get: vi.fn(async () => null), set: vi.fn(async () => {}), remove: mocks.remove,
} }));
vi.mock('../src/api', () => ({ apiLogout: mocks.logout, apiMe: mocks.me }));
vi.mock('../src/api/client', () => ({
  setAccessToken: (value: string | null) => { mocks.token = value; }, getAccessToken: () => mocks.token,
  registerSessionExpiredHandler: vi.fn(), onTokenRefreshed: vi.fn(),
  apiErrorMessage: (error: Error) => error.message, isUnauthorized: () => false,
}));
const user = { id: 1, username: 'storage', defaultRestSeconds: 90 } as UserDTO;
beforeEach(() => {
  vi.resetModules(); vi.clearAllMocks(); localStorage.clear();
  mocks.token = 'old-token'; mocks.logout.mockResolvedValue(undefined); mocks.remove.mockResolvedValue(true);
});
afterEach(() => { vi.restoreAllMocks(); });

describe('退出的存储失败边界（真实 platform 与 auth）', () => {
  it.each([
    ['logout', false], ['logout', true], ['forceGuest', false], ['forceGuest', true],
  ] as const)('%s：标记写入抛错仍立即 guest，后续操作失败=%s 也独立尝试', async (action, cleanupFails) => {
    const { useAuthStore } = await import('../src/stores/auth');
    const { explicitlyLoggedOut } = await import('../src/lib/platform');
    useAuthStore.setState({ status: 'authed', user });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('full', 'QuotaExceededError'); });
    if (cleanupFails) {
      mocks.logout.mockRejectedValueOnce(new Error('offline'));
      mocks.remove.mockRejectedValueOnce(new Error('secure storage failure'));
    }
    const pending = useAuthStore.getState()[action]();
    expect(useAuthStore.getState()).toMatchObject({ status: 'guest', user: null });
    expect(mocks.token).toBeNull();
    expect(mocks.restClear).toHaveBeenCalledWith(user.id);
    expect(useAuthStore.getState().error).toContain('无法保证重启');
    await pending;
    await vi.waitFor(() => expect(mocks.remove.mock.calls.map(call => call[0])).toEqual(['js_rt', 'js_refresh_pending']));
    if (cleanupFails) await vi.waitFor(() => expect(useAuthStore.getState().error).toContain('未完成'));
    expect(mocks.logout).toHaveBeenCalledOnce();
    expect(useAuthStore.getState().error).toContain('无法保证重启');
    // 磁盘没有退出标记，内存仍不能自动重登；读取也抛错时同样成立。
    expect(localStorage.getItem('js_explicit_logout')).toBeNull();
    expect(explicitlyLoggedOut()).toBe(true);
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('read denied'); });
    expect(explicitlyLoggedOut()).toBe(true);
    await useAuthStore.getState().bootstrap();
    expect(useAuthStore.getState().status).toBe('guest');
    expect(mocks.me).not.toHaveBeenCalled();
  });

  it('退出等待锁时另一个登录推进世代：仍撤销原family，不清理新凭据', async () => {
    let run!: () => Promise<void>;
    const request = vi.fn((_name: string, callback: () => Promise<void>) => new Promise<void>((resolve, reject) => {
      run = async () => { try { await callback(); resolve(); } catch (e) { reject(e); } };
    }));
    vi.stubGlobal('navigator', { locks: { request } });
    try {
      const { useAuthStore } = await import('../src/stores/auth');
      const { advanceSession } = await import('../src/lib/session-boundary');
      useAuthStore.setState({ status: 'authed', user });
      const pending = useAuthStore.getState().logout();
      advanceSession(); mocks.token = 'new-session';
      useAuthStore.setState({ status: 'authed', user: { ...user, id: 2 } });
      await run(); await pending;
      expect(mocks.logout).toHaveBeenCalledExactlyOnceWith('old-token');
      expect(mocks.remove).not.toHaveBeenCalled();
      expect(mocks.token).toBe('new-session'); expect(useAuthStore.getState().user?.id).toBe(2);
    } finally { vi.unstubAllGlobals(); }
  });
  it('冷启动无access证明时不调用共享Cookie退出，保留明确远端未确认说明', async () => {
    mocks.token = null;
    const { useAuthStore } = await import('../src/stores/auth');
    useAuthStore.setState({ status: 'authed', user });
    await useAuthStore.getState().logout();
    expect(mocks.logout).not.toHaveBeenCalled();
    expect(useAuthStore.getState().error).toContain('远端撤销');
    expect(mocks.remove.mock.calls.map(call => call[0])).toEqual(['js_rt', 'js_refresh_pending']);
  });
  it('platform 冷启动时 localStorage 全面不可访问也不抛异常', async () => {
    vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => { throw new DOMException('denied', 'SecurityError'); });
    const platform = await import('../src/lib/platform');
    expect(platform.explicitlyLoggedOut()).toBe(true);
    expect(() => platform.markLoggedOut(true)).toThrow('denied');
    expect(platform.explicitlyLoggedOut()).toBe(true);
  });

  it('全部 localStorage 不可访问时冷启动和退出仍保守返回 guest', async () => {
    vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => { throw new DOMException('denied', 'SecurityError'); });
    const { useAuthStore } = await import('../src/stores/auth');
    expect(useAuthStore.getState().status).toBe('guest');
    await expect(useAuthStore.getState().bootstrap()).resolves.toBeUndefined();
    expect(mocks.me).not.toHaveBeenCalled();
    const { useTimerStore } = await import('../src/stores/timer');
    expect(useTimerStore.getState().defaultSeconds).toBe(90);
    expect(() => useTimerStore.getState().setDefault(120)).not.toThrow();
    await expect(useAuthStore.getState().logout()).resolves.toBeUndefined();
    expect(useAuthStore.getState()).toMatchObject({ status: 'guest', user: null });
    expect(mocks.logout).toHaveBeenCalledOnce();
  });

  it('解除退出标记失败不能误登录，也不能解除内存退出状态', async () => {
    const { useAuthStore } = await import('../src/stores/auth');
    const { markLoggedOut, explicitlyLoggedOut } = await import('../src/lib/platform');
    markLoggedOut(true);
    useAuthStore.setState({ status: 'guest', user: null }); mocks.token = null;
    // 即使磁盘标记已丢失，解除失败也要保留此前的内存退出状态。
    localStorage.clear();
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => { throw new Error('remove denied'); });
    await expect(useAuthStore.getState().applyTokens({ accessToken: 'new', user })).rejects.toThrow('remove denied');
    expect(useAuthStore.getState()).toMatchObject({ status: 'guest', user: null, recoveryRevision: 0 });
    expect(mocks.token).toBeNull();
    expect(explicitlyLoggedOut()).toBe(true);
    vi.restoreAllMocks();
    await useAuthStore.getState().applyTokens({ accessToken: 'new', user });
    expect(explicitlyLoggedOut()).toBe(false);
    expect(useAuthStore.getState().status).toBe('authed');
  });
});
