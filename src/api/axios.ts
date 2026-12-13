import axios from 'axios';
import { STORAGE_KEYS } from '@/utils/constants';
import { redirectTo } from '@/utils/navigate';
import type { ApiResponse } from '@/types';

const instance = axios.create({
  baseURL: import.meta.env.VITE_API_BASE || 'http://localhost:3000/api',
  timeout: 60000,
  withCredentials: true,
});

instance.interceptors.request.use(
  (config) => {
    const token = localStorage.getItem(STORAGE_KEYS.TOKEN);
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  },
  (error) => {
    return Promise.reject(error);
  }
);

// 统一把各种失败（后端 4xx/5xx、网络断、超时）规范成带 message 的 Error：
// 浏览器端始终能看到"具体是什么错"；带 requestId 时附追踪号，凭它到服务端日志对账
function normalizeError(error: any): Error {
  const data = error.response?.data;
  let msg: string | undefined = data?.message;

  if (!msg) {
    if (!error.response) {
      msg = error.code === 'ECONNABORTED'
        ? '请求超时：网络不稳定（VPN 抖动或服务重启中），请稍后重试'
        : '网络异常：服务不可达，请检查 VPN 连接后重试';
    } else {
      msg = `请求失败 (${error.response.status})`;
    }
  }

  const rid = data?.requestId as string | undefined;
  const err: any = new Error(rid ? `${msg}（追踪 #${rid}）` : msg);
  err.requestId = rid;
  err.status = error.response?.status;
  return err;
}

instance.interceptors.response.use(
  (response) => {
    return response.data;
  },
  (error) => {
    // 会话过期（401）：清凭证、静默回登录页。
    // 例外：登录接口本身的 401（密码错误）必须正常抛出给登录页显示。
    // 其余 401 挂起不再 reject——过期时页面即将卸载，若继续抛错会让
    // 每个并发请求各弹一条报错（"长期未登录切回报错风暴"的根因）
    const isLoginReq = String(error.config?.url || '').includes('/auth/login');
    if (error.response?.status === 401 && !isLoginReq) {
      localStorage.removeItem(STORAGE_KEYS.TOKEN);
      localStorage.removeItem(STORAGE_KEYS.USER_INFO);
      redirectTo('/login');
      return new Promise(() => {});
    }
    return Promise.reject(normalizeError(error));
  }
);

export async function get<T = unknown>(url: string, params?: Record<string, unknown>): Promise<T> {
  const response = await instance.get<ApiResponse<T>>(url, { params });
  return response as unknown as T;
}

export async function post<T = unknown>(url: string, data?: unknown): Promise<T> {
  const response = await instance.post<ApiResponse<T>>(url, data);
  return response as unknown as T;
}

export async function put<T = unknown>(url: string, data?: unknown): Promise<T> {
  const response = await instance.put<ApiResponse<T>>(url, data);
  return response as unknown as T;
}

export async function del<T = unknown>(url: string): Promise<T> {
  const response = await instance.delete<ApiResponse<T>>(url);
  return response as unknown as T;
}

export async function upload<T = unknown>(url: string, formData: FormData): Promise<T> {
  const response = await instance.post<ApiResponse<T>>(url, formData, {
    headers: {
      'Content-Type': 'multipart/form-data',
    },
  });
  return response as unknown as T;
}

export function getAuthToken(): string | null {
  return localStorage.getItem(STORAGE_KEYS.TOKEN);
}

export default instance;
