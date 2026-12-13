import { Request, Response } from 'express';
import { login, register, isAdminUninitialized, setupAdminPassword } from '../services/authService';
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
    if (e?.message?.startsWith?.('SETUP_REQUIRED:')) {
      return res.status(401).json({ success: false, code: 'NEED_SETUP', message: '首次使用，请先设置管理员密码' });
    }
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


// GET /api/auth/setup-required —— 登录页用来判断是否走初始化引导
export async function handleSetupRequired(_req: Request, res: Response) {
  const required = await isAdminUninitialized();
  res.json({ success: true, data: { required } });
}

// POST /api/auth/setup —— 首启设置管理员密码（仅 admin 密码为空时可用，一次性）
export async function handleSetup(req: Request, res: Response) {
  const { password } = req.body || {};
  if (!password) {
    return res.status(400).json({ success: false, message: '请输入密码' });
  }
  try {
    await setupAdminPassword(password);
    reqLog(req).info('auth', '首启设置管理员密码完成');
    res.json({ success: true, message: '设置成功' });
  } catch (e: any) {
    const m = String(e?.message || '');
    if (m.startsWith('SETUP_NOT_ALLOWED:')) {
      return res.status(403).json({ success: false, message: m.replace('SETUP_NOT_ALLOWED: ', '') });
    }
    reqLog(req).warn('auth', '首启设置密码被拒', { err: m });
    res.status(400).json({ success: false, message: m || '设置失败' });
  }
}
