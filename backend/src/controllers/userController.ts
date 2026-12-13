import { Request, Response } from 'express';
import { reqLog } from '../utils/logger';
import bcrypt from 'bcryptjs';
import { getAllUsers, findUserById, findUserByUsername, updateUser as updateUserRepo, deleteUser as deleteUserRepo, createUser as createUserRepo } from '../repositories/userRepository';
import type { User } from '../types';

export async function getUsers(req: Request, res: Response) {
  const users = await getAllUsers();
  
  const sanitizedUsers = users.map((user) => ({
    id: user.id,
    username: user.username,
    role: user.role,
    status: user.status,
    created_at: user.created_at,
    updated_at: user.updated_at,
  }));

  res.json({ success: true, data: sanitizedUsers });
}

export async function getUser(req: Request, res: Response) {
  const { id } = req.params;
  const user = await findUserById(Number(id));

  if (!user) {
    return res.status(404).json({ success: false, message: '用户不存在' });
  }

  res.json({
    success: true,
    data: {
      id: user.id,
      username: user.username,
      role: user.role,
      status: user.status,
      created_at: user.created_at,
      updated_at: user.updated_at,
    },
  });
}

// 创建成员时的默认密码（管理员无需填写，创建后弹窗复制发给对方）
export const DEFAULT_CREATE_PASSWORD = 'protohub123';

export async function createUser(req: Request, res: Response) {
  const { username, email, role } = req.body;
  // 密码可选：不填用默认密码，长度校验只对自定义密码生效
  const password = req.body.password || DEFAULT_CREATE_PASSWORD;

  if (!username) {
    return res.status(400).json({ success: false, message: '用户名不能为空' });
  }

  if (password.length < 6) {
    return res.status(400).json({ success: false, message: '密码长度不能少于6位' });
  }

  const hashedPassword = await bcrypt.hash(password, 10);

  try {
    const user = await createUserRepo({
      username,
      password: hashedPassword,
      email,
      role: role === 'super_admin' ? 'super_admin' : 'admin',
      status: 'active',
    });

    reqLog(req).info('users', '创建成员', { username, role: user.role, defaultPwd: !req.body.password });
    res.status(201).json({
      success: true,
      data: {
        id: user.id,
        username: user.username,
        role: user.role,
        status: user.status,
        password, // 返回实际使用的密码，前端弹窗复制给对方
        created_at: user.created_at,
        updated_at: user.updated_at,
      },
    });
  } catch (e: any) {
    const m = String(e?.message || '');
    if (m.includes('已存在') || m.includes('UNIQUE')) {
      return res.status(409).json({ success: false, message: '用户名已存在' });
    }
    reqLog(req).error('users', '创建用户失败', { err: e, username: req.body?.username });
    res.status(500).json({ success: false, message: m || '创建用户失败', requestId: (req as any).requestId });
  }
}

export async function updateUser(req: Request, res: Response) {
  const { id } = req.params;
  const { username, password, status, email } = req.body;

  const updates: Partial<User> = {};
  
  if (username) updates.username = username;
  if (status) updates.status = status as User['status'];
  if (password) updates.password = await bcrypt.hash(password, 10);
  if (email !== undefined) updates.email = email;

  const user = await updateUserRepo(Number(id), updates);

  if (!user) {
    return res.status(404).json({ success: false, message: '用户不存在' });
  }

  res.json({
    success: true,
    data: {
      id: user.id,
      username: user.username,
      role: user.role,
      status: user.status,
      created_at: user.created_at,
      updated_at: user.updated_at,
    },
  });
}

export async function deleteUser(req: Request, res: Response) {
  const { id } = req.params;

  if (req.user?.id === Number(id)) {
    return res.status(400).json({ success: false, message: '不能删除自己' });
  }

  const user = await findUserById(Number(id));

  if (!user) {
    return res.status(404).json({ success: false, message: '用户不存在' });
  }

  await deleteUserRepo(Number(id));

  res.json({ success: true, message: '删除成功' });
}

// 用户自己改密码
export async function changeMyPassword(req: Request, res: Response) {
  const userId = req.user?.id;
  if (!userId) {
    return res.status(401).json({ success: false, message: '未授权' });
  }

  const { oldPassword, newPassword } = req.body;
  if (!oldPassword || !newPassword) {
    return res.status(400).json({ success: false, message: '旧密码和新密码不能为空' });
  }
  if (newPassword.length < 6) {
    return res.status(400).json({ success: false, message: '新密码长度不能少于6位' });
  }
  if (oldPassword === newPassword) {
    return res.status(400).json({ success: false, message: '新密码不能与旧密码相同' });
  }

  const user = await findUserById(userId);
  if (!user) {
    return res.status(404).json({ success: false, message: '用户不存在' });
  }

  const ok = await bcrypt.compare(oldPassword, user.password);
  if (!ok) {
    return res.status(401).json({ success: false, message: '旧密码错误' });
  }

  const hashed = await bcrypt.hash(newPassword, 10);
  await updateUserRepo(userId, { password: hashed });

  res.json({ success: true, message: '密码修改成功' });
}

// 管理员重置成员密码为默认值（成员登录后自行修改）
export const DEFAULT_RESET_PASSWORD = 'protohub123';

export async function resetUserPassword(req: Request, res: Response) {
  const { id } = req.params;

  if (req.user?.id === Number(id)) {
    return res.status(400).json({ success: false, message: '重置自己请用「修改密码」' });
  }

  const user = await findUserById(Number(id));
  if (!user) {
    return res.status(404).json({ success: false, message: '用户不存在' });
  }

  const hashed = await bcrypt.hash(DEFAULT_RESET_PASSWORD, 10);
  await updateUserRepo(Number(id), { password: hashed });

  res.json({ success: true, message: `已重置为默认密码 ${DEFAULT_RESET_PASSWORD}` });
}
