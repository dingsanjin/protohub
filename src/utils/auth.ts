import { STORAGE_KEYS } from '@/utils/constants';

// 解析 JWT payload，判断是否已过期（留 10s 缓冲，避免边界上整数秒误差）
// 无 exp 字段时视为永不过期；解析失败视为过期，触发重新登录
export function isTokenExpired(token: string): boolean {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return true;
    const payload = JSON.parse(atob(parts[1].replace(/-/g, '+').replace(/_/g, '/')));
    if (!payload.exp) return false;
    return Date.now() / 1000 > payload.exp - 10;
  } catch {
    return true;
  }
}

// 清除本地登录态
export function clearAuthState(): void {
  localStorage.removeItem(STORAGE_KEYS.TOKEN);
  localStorage.removeItem(STORAGE_KEYS.USER_INFO);
}
