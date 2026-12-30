import axios from 'axios';
import type { AuthTokensDTO, ChangePasswordInput, LoginInput, RegisterInput, UpdateMeInput, UserDTO } from '@jiansheng/shared';
import { API_BASE_URL, authPost, http } from './client';
import { isNative, loadRefreshToken } from '../lib/platform';

export function apiRegister(input: RegisterInput): Promise<AuthTokensDTO> {
  return authPost('/api/auth/register', input);
}

export function apiLogin(input: LoginInput): Promise<AuthTokensDTO> {
  return authPost('/api/auth/login', input);
}

export async function apiLogout(targetAccessToken?: string): Promise<void> {
  if (targetAccessToken) {
    // 撤销的是点击退出时绑定的family，不读取共享Cookie，也不清除后来登录的新Cookie。
    await axios.post(`${API_BASE_URL}/api/auth/logout-session`, {}, { withCredentials: false, timeout: 15000,
      headers: { authorization: `Bearer ${targetAccessToken}` } });
    return;
  }
  await authPost('/api/auth/logout', isNative() ? { refreshToken: await loadRefreshToken() } : {});
}

export async function apiChangePassword(input: ChangePasswordInput): Promise<AuthTokensDTO> {
  const res = await http.put<AuthTokensDTO>('/api/auth/password', input, { withCredentials: !isNative(), _skipAuthRefresh: true });
  return res.data;
}

/** 更新用户设置（当前仅组间休息默认时长） */
export async function apiUpdateMe(input: UpdateMeInput): Promise<UserDTO> {
  const res = await http.patch<{ user: UserDTO }>('/api/auth/me', input);
  return res.data.user;
}
