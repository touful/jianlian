import { create } from 'zustand';
import type { ChangePasswordInput, LoginInput, RegisterInput, UserDTO } from '@jiansheng/shared';
import { apiChangePassword, apiLogin, apiLogout, apiRegister } from '../api';
import { apiErrorMessage, isUnauthorized, onTokenRefreshed, registerSessionExpiredHandler, setAccessToken, getAccessToken, refreshSession } from '../api/client';
import {
  clearRefreshToken, saveRefreshToken, clearRefreshRequest, explicitlyLoggedOut, markLoggedOut,
  forgetUser, hasStoredSession, rememberedUser, rememberUser,
} from '../lib/platform';
import { advanceSession, sessionGeneration, withSessionLock } from '../lib/session-boundary';
import { withPendingDefault } from '../lib/pending-settings';
import { useTimerStore } from './timer';
import { clearRestNotifications } from '../lib/rest-notifications';
import { DEFAULT_REST_SECONDS } from '@jiansheng/shared';

export type AuthStatus = 'loading' | 'updating' | 'authed' | 'guest' | 'offline';
type Tokens = { accessToken: string; refreshToken?: string; user: UserDTO };
interface AuthState {
  status: AuthStatus;
  user: UserDTO | null;
  /** 新凭据提交成功后重新恢复训练；普通续期不改变此版本。 */
  recoveryRevision: number;
  error: string;
  bootstrap: () => Promise<void>;
  applyTokens: (tokens: Tokens) => Promise<void>;
  login: (input: LoginInput) => Promise<void>;
  register: (input: RegisterInput) => Promise<void>;
  logout: () => Promise<void>;
  changePassword: (input: ChangePasswordInput) => Promise<void>;
  forceGuest: () => void;
}

/** 通知其他标签页清除旧用户视图，不通过广播传输任何令牌。 */
const channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('jiansheng-session') : null;
function clearIdentity(preserveToken = false, preserveRest = false): void {
  const restOwner = useTimerStore.getState().ownerId ?? useAuthStore.getState().user?.id;
  if (!preserveRest) void clearRestNotifications(restOwner).catch(() => {});
  advanceSession();
  if (!preserveToken) setAccessToken(null);
  // 旧恢复边界的订阅可能尚未卸载，先解除归属，避免 skip 抹掉磁盘计时。
  useTimerStore.setState({ ownerId: null });
  useTimerStore.getState().skip();
  // 退出只重置内存，不能让偏好存储异常阻断身份清理。
  useTimerStore.setState({ defaultSeconds: DEFAULT_REST_SECONDS });
}

const logoutMarkerError = '退出标记保存失败：本次运行已退出，但无法保证重启后仍保持退出，请检查设备存储。';
const logoutCleanupError = '已在本机退出，但远端撤销或凭据清理未完成，请联网后重新登录并修改密码。';

/** 每一步独立尝试，不能因远端或某项安全存储失败而跳过后续清理。 */
async function revokeAndClear(target: string | null, generation: number): Promise<void> {
  let failed = false;
  // 有证明时，即使世代已变也撤销旧family；绝不拿当前Cookie替代旧目标。
  if (target) {
    try { await apiLogout(target); } catch { failed = true; }
  } else {
    // 冷启动尚无绑定证明，广播可能迟于新Cookie落盘；不能拿共享Cookie猜退出目标。
    failed = true;
  }
  if (generation === sessionGeneration()) {
    for (const operation of [clearRefreshToken, clearRefreshRequest]) {
      try { await operation(); } catch { failed = true; }
    }
  }
  if (failed) throw new Error(logoutCleanupError);
}

export const useAuthStore = create<AuthState>((set) => ({
  status: explicitlyLoggedOut() ? 'guest' : 'loading', user: null, recoveryRevision: 0, error: '',

  async applyTokens({ accessToken, refreshToken, user }) {
    const generation = sessionGeneration();
    // 原生安全存储写入完成后才显示登录成功，不能悄悄降级成仅内存登录。
    if (refreshToken) await saveRefreshToken(refreshToken);
    await clearRefreshRequest();
    if (generation !== sessionGeneration()) throw new Error('登录操作已取消');
    markLoggedOut(false);
    setAccessToken(accessToken);
    const effective = withPendingDefault(user);
    useTimerStore.getState().setDefault(effective.defaultRestSeconds);
    set(s => ({ status: 'authed', user: effective, error: '', recoveryRevision: s.recoveryRevision + 1 }));
  },

  async bootstrap() {
    if (explicitlyLoggedOut()) { set({ status: 'guest', user: null }); return; }
    const generation = sessionGeneration();
    const remembered = rememberedUser();
    if (remembered && await hasStoredSession()) {
      if (generation !== sessionGeneration() || explicitlyLoggedOut()) return;
      // 先用本机资料打开训练，后台续期：断网保持本机记录，401 由会话失效处理退出。
      const effective = withPendingDefault(remembered);
      useTimerStore.getState().setDefault(effective.defaultRestSeconds);
      set({ status: 'authed', user: effective, error: '' });
      void refreshSession().catch(() => {});
      return;
    }
    set({ status: 'loading', error: '' });
    try {
      // 冷启动内存中没有 Access Token，直接续期，省去必然 401 的一次往返；成功由 onTokenRefreshed 写入用户。
      await refreshSession();
    } catch (error) {
      if (generation !== sessionGeneration() || isUnauthorized(error)) return;
      set({ status: 'offline', user: null, error: apiErrorMessage(error) });
    }
  },

  async login(input) {
    await withSessionLock(async () => {
      clearIdentity();
      set({ user: null });
      const generation = sessionGeneration();
      const tokens = await apiLogin(input);
      if (generation !== sessionGeneration()) throw new Error('登录操作已取消');
      await useAuthStore.getState().applyTokens(tokens);
      channel?.postMessage('changed');
    });
  },
  async register(input) {
    await withSessionLock(async () => {
      clearIdentity();
      set({ user: null });
      const generation = sessionGeneration();
      const tokens = await apiRegister(input);
      if (generation !== sessionGeneration()) throw new Error('注册操作已取消');
      await useAuthStore.getState().applyTokens(tokens);
      channel?.postMessage('changed');
    });
  },

  async logout() {
    const target = getAccessToken();
    // 先在内存中退出，再分别尝试标记、广播、撤销和存储清理。
    clearIdentity();
    forgetUser();
    set({ status: 'guest', user: null, error: '' });
    const generation = sessionGeneration();
    let markerError = '';
    try { markLoggedOut(true); } catch { markerError = logoutMarkerError; set({ error: markerError }); }
    try { channel?.postMessage('logout'); } catch { /* 广播失败不能阻断本机退出。 */ }
    try {
      await withSessionLock(async () => {
        await revokeAndClear(target, generation);
      });
    } catch {
      if (generation === sessionGeneration()) set({ error: [markerError, logoutCleanupError].filter(Boolean).join(' ') });
    }
  },

  async changePassword(input) {
    // 先静默续期，再持有跨标签页锁改密，防止刷新响应覆盖新 Cookie。
    const generation = sessionGeneration();
    await refreshSession();
    await withSessionLock(async () => {
      if (generation !== sessionGeneration()) throw new Error('改密操作已取消');
      const tokens = await apiChangePassword(input);
      if (generation !== sessionGeneration()) throw new Error('改密操作已取消');
      clearIdentity(false, true); // 同账号改密只重建视图，原生休息继续；失败转 guest 时再取消。
      // 不用 loading：凭据写入期间不能触发 bootstrap，也不能展示旧训练页面。
      set({ status: 'updating', user: null, error: '' });
      const replacementGeneration = sessionGeneration();
      try {
        await useAuthStore.getState().applyTokens(tokens);
        channel?.postMessage('changed');
      } catch (error) {
        if (replacementGeneration === sessionGeneration()) {
          useAuthStore.getState().forceGuest();
          set(s => ({ error: [`密码已修改，但新凭据保存失败，请重新登录：${apiErrorMessage(error)}`, s.error].filter(Boolean).join(' ') }));
        }
        throw error;
      }
    });
  },

  forceGuest() {
    const target = getAccessToken();
    clearIdentity();
    forgetUser();
    set({ status: 'guest', user: null, error: '' });
    const generation = sessionGeneration();
    let markerError = '';
    try { markLoggedOut(true); } catch { markerError = logoutMarkerError; set({ error: markerError }); }
    // 不等待当前刷新持有的锁，清理完成前也保持 guest。
    void withSessionLock(async () => {
      await revokeAndClear(target, generation);
    }).catch(() => {
      if (generation === sessionGeneration()) set(s => ({ error: [s.error, markerError, logoutCleanupError].filter((message, i, all) => message && all.indexOf(message) === i).join(' ') }));
    });
  },
}));

registerSessionExpiredHandler(() => useAuthStore.getState().forceGuest());
// 每次确认身份（登录、续期、修改设置）都刷新本机资料，供下次断网冷启动使用。
useAuthStore.subscribe((state, previous) => {
  if (state.status === 'authed' && state.user && (state.user !== previous.user || previous.status !== 'authed')) rememberUser(state.user);
});
onTokenRefreshed((user) => {
  // 无 Web Lock 的运行时仍可能并发续期；不能绕过新凭据落盘与训练恢复门禁。
  const state = useAuthStore.getState();
  if (state.status === 'updating') return;
  const previous = state.user;
  if (previous && previous.id !== user.id) {
    // Cookie 可能在另一标签页切换身份，禁止旧身份请求自动重放给新账号。
    clearIdentity(true);
  }
  // 断网时改过的默认休息时长尚未补发，续期返回的旧值不能把它冲掉。
  const effective = withPendingDefault(user);
  useTimerStore.getState().setDefault(effective.defaultRestSeconds);
  useAuthStore.setState({ status: 'authed', user: effective, error: '' });
});
if (channel) channel.onmessage = (event) => {
  if (event.data !== 'logout' && event.data !== 'changed') return;
  clearIdentity();
  if (event.data === 'logout') forgetUser();
  useAuthStore.setState({ status: event.data === 'logout' ? 'guest' : 'loading', user: null, error: '' });
};
