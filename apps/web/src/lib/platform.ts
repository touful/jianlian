import { Capacitor } from '@capacitor/core';
import type { UserDTO } from '@jiansheng/shared';
import { isRestSeconds } from '@jiansheng/shared';

export function isNative(): boolean { return Capacitor.isNativePlatform(); }
const RT_KEY = 'js_rt';
const PENDING_KEY = 'js_refresh_pending';
const LOGGED_OUT = 'js_explicit_logout';
const LAST_USER = 'js_last_user_v1';

let secureStorage: {
  get: (k: string) => Promise<string | null>;
  set: (k: string, v: string) => Promise<void>;
  remove: (k: string) => Promise<boolean>;
} | null = null;

async function getSecureStorage() {
  if (!isNative()) return null;
  if (!secureStorage) {
    const { SecureStorage } = await import('@aparajita/capacitor-secure-storage');
    secureStorage = {
      get: async (k) => { const v = await SecureStorage.get(k); return typeof v === 'string' ? v : null; },
      set: (k, v) => SecureStorage.set(k, v),
      remove: (k) => SecureStorage.remove(k),
    };
  }
  return secureStorage;
}

/** Web 只依赖持久 HttpOnly Cookie，不在 JS 中保留 Refresh Token。 */
export async function saveRefreshToken(token: string): Promise<void> {
  const store = await getSecureStorage();
  if (store) await store.set(RT_KEY, token);
}
export async function loadRefreshToken(): Promise<string | null> {
  const store = await getSecureStorage();
  return store ? store.get(RT_KEY) : null;
}
export async function clearRefreshToken(): Promise<void> {
  const store = await getSecureStorage();
  if (store) await store.remove(RT_KEY);
}
/** 原生只在加密存储仍有令牌时允许本机冷启动；Web 的 HttpOnly Cookie 不可见，由后台续期校验。 */
export async function hasStoredSession(): Promise<boolean> {
  if (!isNative()) return true;
  try { return !!(await loadRefreshToken()); } catch { return false; }
}

/** 上次登录的非凭据资料，只用于断网冷启动直接打开本机训练；不能代替服务端会话。 */
export function rememberUser(user: UserDTO, strict = false): void {
  const { id, username, email, defaultRestSeconds, createdAt } = user;
  try { localStorage.setItem(LAST_USER, JSON.stringify({ id, username, email, defaultRestSeconds, createdAt })); }
  catch (error) { if (strict) throw error; /* 普通身份镜像失败退回联网冷启动；设置确认不可吞错。 */ }
}
export function rememberedUser(): UserDTO | null {
  try {
    const raw = localStorage.getItem(LAST_USER);
    if (!raw) return null;
    const value = JSON.parse(raw) as UserDTO;
    const valid = Number.isSafeInteger(value?.id) && value.id > 0 && typeof value.username === 'string'
      && (value.email === null || typeof value.email === 'string') && typeof value.createdAt === 'string'
      && isRestSeconds(value.defaultRestSeconds);
    return valid ? value : null;
  } catch { return null; }
}
export function forgetUser(): void {
  try { localStorage.removeItem(LAST_USER); } catch { /* 退出标记仍会阻止本机冷启动。 */ }
}

// 写盘失败也必须保留本次运行的退出边界；解除边界则必须先写盘成功。
let loggedOutInMemory = false;
export function explicitlyLoggedOut(): boolean {
  if (loggedOutInMemory) return true;
  try { return localStorage.getItem(LOGGED_OUT) === '1'; }
  catch { return true; } // 冷启动无法确认退出标记时，保守地要求重新登录。
}
export function markLoggedOut(value: boolean): void {
  if (value) {
    loggedOutInMemory = true;
    localStorage.setItem(LOGGED_OUT, '1');
  } else {
    try { localStorage.removeItem(LOGGED_OUT); }
    catch (error) { loggedOutInMemory = true; throw error; }
    loggedOutInMemory = false;
  }
}

/** 仅持久化无权限的随机请求标识；原生旧令牌仍只存在加密存储。 */
export async function refreshRequestId(): Promise<string> {
  const store = await getSecureStorage();
  const existing = store ? await store.get(PENDING_KEY) : localStorage.getItem(PENDING_KEY);
  if (existing) return existing;
  const id = crypto.randomUUID();
  if (store) await store.set(PENDING_KEY, id);
  else localStorage.setItem(PENDING_KEY, id);
  return id;
}
export async function clearRefreshRequest(): Promise<void> {
  const store = await getSecureStorage();
  if (store) await store.remove(PENDING_KEY);
  else localStorage.removeItem(PENDING_KEY);
}
