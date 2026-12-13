import { Request, Response } from 'express';
import { login, register } from '../services/authService';
import { reqLog } from '../utils/logger';

export async function handleLogin(req: Request, res: Response) {
  const { username, password } = req.body;

  if (!username || !password) {
    return res.status(400).json({ success: false, message: '用户名和密码不能为空' });
  }

  let result;
  try {
    result = await login(username, password);
  } catch (e: any) {
    if (e?.message?.startsWith?.('LOGIN_RATE_LIMITED:')) {
      reqLog(req).warn('auth', '登录被限速', { username });
      return res.status(429).json({ success: false, message: e.message.replace('LOGIN_RATE_LIMITED: ', ''), requestId: (req as any).requestId });
    }
    throw e;
  }

  if (!result) {
    return res.status(401).json({ success: false, message: '用户名或密码错误' });
  }

  const { user, token } = result;

  res.json({
    success: true,
    data: {
      id: user.id,
      username: user.username,
      role: user.role,
      token,
    },
  });
}

export async function handleRegister(req: Request, res: Response) {
  const { username, password } = req.body;

  if (!username || !password) {
    return res.status(400).json({ success: false, message: '用户名和密码不能为空' });
  }

  if (password.length < 6) {
    return res.status(400).json({ success: false, message: '密码长度不能少于6位' });
  }

  try {
    const user = await register(username, password);
    res.status(201).json({
      success: true,
      data: {
        id: user.id,
        username: user.username,
        role: user.role,
      },
    });
  } catch (err) {
    if (err instanceof Error && err.message === '用户名已存在') {
      return res.status(409).json({ success: false, message: err.message });
    }
    reqLog(req).error('auth', '注册失败', { err, username });
    res.status(500).json({ success: false, message: (err as Error)?.message || '注册失败', requestId: (req as any).requestId });
  }
}

export async function handleLogout(req: Request, res: Response) {
  res.json({ success: true, message: '已退出登录' });
}
