import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { findUserByUsername, findUserByEmail, createUser as createUserRepo, updateUser } from '../repositories/userRepository';
import type { User, JwtPayload } from '../types';

// 登录失败限速（内存计数，进程重启即清）：同一账号连错 5 次锁 10 分钟，防弱密码被脚本爆破
const LOGIN_MAX_ATTEMPTS = 5;
const LOGIN_LOCK_MS = 10 * 60 * 1000;
const loginAttempts = new Map<string, { count: number; lockedUntil: number }>();

export async function login(identifier: string, password: string): Promise<{ user: User; token: string } | null> {
  const attemptKey = identifier.trim().toLowerCase();
  const attempt = loginAttempts.get(attemptKey);
  if (attempt && attempt.lockedUntil > Date.now()) {
    const mins = Math.ceil((attempt.lockedUntil - Date.now()) / 60000);
    throw new Error(`LOGIN_RATE_LIMITED: 失败次数过多，账号已临时锁定，请约 ${mins} 分钟后再试`);
  }

  let user = await findUserByUsername(identifier);

  if (!user) {
    user = await findUserByEmail(identifier);
  }

  if (!user || user.status !== 'active') {
    return null;
  }

  // 首次启动：admin 密码为空（种子不设默认密码），引导走初始化流程
  if (!user.password) {
    throw new Error('SETUP_REQUIRED: 首次使用，请先设置管理员密码');
  }

  const isPasswordValid = await bcrypt.compare(password, user.password);

  if (!isPasswordValid) {
    // 防止 Map 无限增长：超限时清掉已过锁定期和已过期时间超过锁定窗的记录
    if (loginAttempts.size > 5000) {
      const now = Date.now();
      for (const [k, v] of loginAttempts) {
        if (v.lockedUntil <= now) loginAttempts.delete(k);
      }
    }
    const count = (attempt?.count || 0) + 1;
    if (count >= LOGIN_MAX_ATTEMPTS) {
      loginAttempts.set(attemptKey, { count: 0, lockedUntil: Date.now() + LOGIN_LOCK_MS });
    } else {
      loginAttempts.set(attemptKey, { count, lockedUntil: 0 });
    }
    return null;
  }

  loginAttempts.delete(attemptKey);

  const token = jwt.sign(
    { id: user.id, username: user.username, role: user.role },
    process.env.JWT_SECRET!,
    { expiresIn: '7d' }
  );

  return { user, token };
}

export async function register(username: string, password: string): Promise<User> {
  const existingUser = await findUserByUsername(username);
  
  if (existingUser) {
    throw new Error('用户名已存在');
  }

  const hashedPassword = await bcrypt.hash(password, 10);

  return createUserRepo({
    username,
    password: hashedPassword,
    role: 'admin',
    status: 'active',
  });
}

export function verifyToken(token: string): JwtPayload | null {
  try {
    return jwt.verify(token, process.env.JWT_SECRET!) as JwtPayload;
  } catch {
    return null;
  }
}


// ===== 首次启动初始化（admin 密码为空时可用） =====
export async function isAdminUninitialized(): Promise<boolean> {
  const user = await findUserByUsername('admin');
  return !user || user.password === '';
}

export async function setupAdminPassword(password: string): Promise<void> {
  const user = await findUserByUsername('admin');
  if (!user) throw new Error('初始化账号不存在');
  if (user.password !== '') {
    throw new Error('SETUP_NOT_ALLOWED: 管理员密码已设置，如需修改请登录后在右上角操作');
  }
  if (password.length < 6) throw new Error('密码长度不能少于6位');
  await updateUser(user.id, { password: await bcrypt.hash(password, 10) });
}
