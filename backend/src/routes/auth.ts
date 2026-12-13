import { Router } from 'express';
import { handleLogin, handleLogout, handleSetupRequired, handleSetup } from '../controllers/authController';
import { authenticate } from '../middlewares/auth';

const router = Router();

router.post('/login', handleLogin);
// 首次启动初始化：检测是否需要设置管理员密码 + 一次性设置（密码为空时才放行）
router.get('/setup-required', handleSetupRequired);
router.post('/setup', handleSetup);
// 注册接口不对公网开放（任何人可自建 admin 账号）；建号统一走「成员」管理页
router.post('/logout', authenticate, handleLogout);

export default router;
