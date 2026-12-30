import axios, { type AxiosError, type InternalAxiosRequestConfig } from 'axios';
import type { UserDTO } from '@jiansheng/shared';
import {
  isNative, loadRefreshToken, saveRefreshToken, refreshRequestId,
  clearRefreshRequest, explicitlyLoggedOut,
} from '../lib/platform';
import { sessionGeneration, withSessionLock } from '../lib/session-boundary';

export const API_BASE_URL = import.meta.env.VITE_API_BASE_URL ?? '';
let accessToken: string | null = null;
export function setAccessToken(token: string | null): void { accessToken = token; }
export function getAccessToken(): string | null { return accessToken; }
let onSessionExpired: (() => void) | null = null;
export function registerSessionExpiredHandler(fn: () => void): void { onSessionExpired = fn; }

export function apiErrorMessage(error: unknown): string {
  if (axios.isAxiosError(error)) {
    const ax = error as AxiosError<{ message?: string }>;
    if (ax.response?.data?.message) return ax.response.data.message;
    if (ax.code === 'ERR_NETWORK') return '网络连接失败，请检查网络';
    if (ax.code === 'ECONNABORTED') return '请求超时，请重试';
    return '请求失败，请稍后重试';
  }
  return error instanceof Error ? error.message : '未知错误';
}
export function isUnauthorized(error: unknown): boolean {
  return axios.isAxiosError(error) && error.response?.status === 401;
}
/** 请求没有得到服务器响应（断网、超时）；页面已有本机数据时不必当作错误打扰。 */
export function isNetworkFailure(error: unknown): boolean {
  return axios.isAxiosError(error) && !error.response && error.code !== 'ERR_CANCELED';
}
const rejectedRefreshes = new WeakSet<object>();
/** 已收到401后续期失败不等于原读取未获响应，不允许透明离线回退掩盖拒绝。 */
export function canReadOffline(error: unknown): boolean {
  return axios.isAxiosError(error) && !error.response && !rejectedRefreshes.has(error)
    && ['ERR_NETWORK', 'ECONNABORTED', 'ETIMEDOUT'].includes(error.code ?? '');
}

declare module 'axios' {
  interface AxiosRequestConfig { _skipAuthRefresh?: boolean; }
}
interface RetriableConfig extends InternalAxiosRequestConfig {
  _retried?: boolean;
  _generation?: number;
}
export const http = axios.create({ baseURL: API_BASE_URL, withCredentials: true, timeout: 15000 });
http.interceptors.request.use(async (raw) => {
  const config = raw as RetriableConfig;
  config._generation ??= sessionGeneration();
  // 没有令牌（冷启动或断网后恢复）时先单飞续期，避免每个请求各自多一次必然 401 的往返。
  if (!accessToken && !config._skipAuthRefresh) await refreshSession().catch(() => {});
  if (config._generation !== sessionGeneration()) throw new axios.CanceledError('账号已切换');
  if (accessToken) config.headers.authorization = `Bearer ${accessToken}`;
  return config;
});

const refreshCallbacks: Array<(user: UserDTO) => void> = [];
export function onTokenRefreshed(fn: (user: UserDTO) => void): void { refreshCallbacks.push(fn); }
let refreshing: Promise<void> | null = null;

async function doRefresh(generation: number): Promise<void> {
  await withSessionLock(async () => {
    if (generation !== sessionGeneration() || explicitlyLoggedOut()) throw new axios.CanceledError('已退出登录');
    const id = await refreshRequestId();
    const body = isNative() ? { refreshToken: await loadRefreshToken() } : undefined;
    try {
      const res = await axios.post<{ accessToken: string; refreshToken?: string; user: UserDTO }>(
        `${API_BASE_URL}/api/auth/refresh`, body,
        { withCredentials: !isNative(), timeout: 15000, headers: { 'x-refresh-request-id': id } },
      );
      if (generation !== sessionGeneration()) throw new axios.CanceledError('账号已切换');
      if (res.data.refreshToken) await saveRefreshToken(res.data.refreshToken);
      await clearRefreshRequest();
      if (generation !== sessionGeneration() || explicitlyLoggedOut()) throw new axios.CanceledError('账号已切换');
      accessToken = res.data.accessToken;
      refreshCallbacks.forEach((fn) => fn(res.data.user));
    } catch (error) {
      // 网络故障/429/500 保留 Cookie、加密令牌和重试标识，不误退出。
      if (isUnauthorized(error) && generation === sessionGeneration()) {
        await clearRefreshRequest();
        onSessionExpired?.();
      }
      throw error;
    }
  });
}
export async function refreshSession(): Promise<void> {
  const generation = sessionGeneration();
  refreshing ??= doRefresh(generation).finally(() => { refreshing = null; });
  return refreshing;
}

http.interceptors.response.use(
  (response) => {
    if ((response.config as RetriableConfig)._generation !== sessionGeneration()) {
      throw new axios.CanceledError('账号已切换');
    }
    return response;
  },
  async (error: AxiosError) => {
    const config = error.config as RetriableConfig | undefined;
    if (config?._generation !== sessionGeneration()) return Promise.reject(new axios.CanceledError('账号已切换'));
    if (error.response?.status === 401 && config && !config._retried && !config._skipAuthRefresh) {
      config._retried = true;
      // 等待另一个请求完成的刷新时无需再次消费 Refresh Token。
      if (accessToken && config.headers.authorization !== `Bearer ${accessToken}`) return http(config);
      try { await refreshSession(); }
      catch (failure) {
        if (failure && typeof failure === 'object') rejectedRefreshes.add(failure);
        throw failure;
      }
      return http(config);
    }
    return Promise.reject(error);
  },
);

export async function authPost<T>(url: string, payload: unknown): Promise<T> {
  const res = await axios.post<T>(`${API_BASE_URL}${url}`, payload, {
    withCredentials: !isNative(), timeout: 15000,
  });
  return res.data;
}
