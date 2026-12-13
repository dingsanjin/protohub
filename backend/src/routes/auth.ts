import { Router } from 'express';
import { handleLogin, handleLogout } from '../controllers/authController';
import { authenticate } from '../middlewares/auth';

const router = Router();

router.post('/login', handleLogin);
// 注册接口不对公网开放（任何人可自建 admin 账号）；建号统一走「成员」管理页
router.post('/logout', authenticate, handleLogout);

export default router;
