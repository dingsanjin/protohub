import { Router } from 'express';
import { getUsers, getUser, createUser, updateUser, deleteUser, changeMyPassword, resetUserPassword } from '../controllers/userController';
import { authenticate, requireSuperAdmin } from '../middlewares/auth';

const router = Router();

// 用户自己改密码（任何登录用户可用，无需 super admin）
router.put('/me/password', authenticate, changeMyPassword);

// 以下需要 super admin
router.get('/', authenticate, requireSuperAdmin, getUsers);
router.get('/:id', authenticate, requireSuperAdmin, getUser);
router.post('/', authenticate, requireSuperAdmin, createUser);
router.post('/:id/reset-password', authenticate, requireSuperAdmin, resetUserPassword);
router.put('/:id', authenticate, requireSuperAdmin, updateUser);
router.delete('/:id', authenticate, requireSuperAdmin, deleteUser);

export default router;
