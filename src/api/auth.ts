import { get, post } from './axios';
import { STORAGE_KEYS } from '@/utils/constants';
import type { LoginData, LoginResponse } from '@/types';

export async function login(data: LoginData): Promise<LoginResponse> {
  return post('/auth/login', data);
}

// 首次启动：检测是否需要设置管理员密码
export async function setupRequired(): Promise<boolean> {
  const r = await get<{ data: { required: boolean } }>('/auth/setup-required');
  return r.data.required;
}

// 首次启动：设置管理员密码（仅密码为空时可用，一次性）
export async function setupPassword(password: string): Promise<void> {
  await post('/auth/setup', { password });
}

export async function logout(): Promise<void> {
  await post('/auth/logout');
}

export async function refreshToken(): Promise<LoginResponse> {
  return post('/auth/refresh');
}

export function getCurrentUser(): { id: number; username: string; role: 'super_admin' | 'admin' } | null {
  try {
    const savedUser = localStorage.getItem(STORAGE_KEYS.USER_INFO);
    if (savedUser) {
      return JSON.parse(savedUser);
    }
  } catch {
    /* ignore */
  }
  return null;
}
