import { createContext, useContext, useState, useEffect, useCallback, type ReactNode } from 'react';
import { login, logout as apiLogout } from '@/api/auth';
import { STORAGE_KEYS } from '@/utils/constants';
import { isTokenExpired, clearAuthState } from '@/utils/auth';
import type { LoginData } from '@/types';

interface UserInfo {
  id: number;
  username: string;
  role: 'super_admin' | 'admin';
}

// 登录态单一数据源：AuthProvider 包在 RouterProvider 外，全组件共享。
// 之前 useAuth 是普通 hook，每个组件各持一份 state 副本——退出时只清当前组件的，
// RequireAuth 感知不到，页面停在原地不回登录页。
function useAuthProvider() {
  const [user, setUser] = useState<UserInfo | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const savedToken = localStorage.getItem(STORAGE_KEYS.TOKEN);
    const savedUser = localStorage.getItem(STORAGE_KEYS.USER_INFO);

    if (savedToken && savedUser) {
      if (isTokenExpired(savedToken)) {
        clearAuthState();
      } else {
        try {
          setToken(savedToken);
          setUser(JSON.parse(savedUser));
        } catch {
          clearAuthState();
        }
      }
    }
    setLoading(false);
  }, []);

  const handleLogin = useCallback(async (data: LoginData) => {
    const response = await login(data);
    if (response.success && response.data) {
      const { id, username, role, token: newToken } = response.data;
      const userInfo: UserInfo = { id, username, role };

      localStorage.setItem(STORAGE_KEYS.TOKEN, newToken);
      localStorage.setItem(STORAGE_KEYS.USER_INFO, JSON.stringify(userInfo));

      setToken(newToken);
      setUser(userInfo);

      return true;
    }
    return false;
  }, []);

  const handleLogout = useCallback(async () => {
    try {
      await apiLogout();
    } catch {
      // 注销失败时仍然清理本地状态
    } finally {
      localStorage.removeItem(STORAGE_KEYS.TOKEN);
      localStorage.removeItem(STORAGE_KEYS.USER_INFO);
      setToken(null);
      setUser(null);
    }
  }, []);

  const isSuperAdmin = useCallback(() => {
    return user?.role === 'super_admin';
  }, [user]);

  const isAdmin = useCallback(() => {
    return user?.role === 'admin';
  }, [user]);

  return {
    user,
    token,
    loading,
    login: handleLogin,
    logout: handleLogout,
    isSuperAdmin,
    isAdmin,
    isAuthenticated: !!user && !!token,
  };
}

const AuthContext = createContext<ReturnType<typeof useAuthProvider> | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const value = useAuthProvider();
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth 必须在 <AuthProvider> 内使用');
  }
  return ctx;
}
