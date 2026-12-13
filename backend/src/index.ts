import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import authRoutes from './routes/auth';
import userRoutes from './routes/users';
import fileRoutes from './routes/files';
import folderRoutes from './routes/folders';
import previewRoutes from './routes/preview';
import { errorHandler } from './middlewares/error';
import { isoTimeMiddleware } from './middlewares/isoTime';
import { findFileByShortId } from './repositories/fileRepository';
import { logger } from './utils/logger';

const app = express();

// 启动自检：缺 JWT_SECRET 时开机即报清楚，避免首次登录才莫名崩溃
if (!process.env.JWT_SECRET) {
  console.error('[启动失败] 未配置 JWT_SECRET：请复制 backend/.env.example 为 .env 并设置随机长串');
  process.exit(1);
}
const PORT = process.env.PORT || 3000;

app.use(cors({
  origin: true,
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With'],
}));
app.options('*', cors({
  origin: true,
  credentials: true,
}));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(isoTimeMiddleware);

// 请求追踪：每个请求分配 8 位短 id，贯穿日志与错误响应，浏览器报错里带出便于对账
app.use((req, _res, next) => {
  (req as any).requestId = crypto.randomUUID().replace(/-/g, '').slice(0, 8);
  next();
});

// 请求日志：排查上传失败等问题的依据（docker logs protohub / pm2 logs 可查）。
// finish=正常响应；close 时若响应未写完说明连接中途断开（VPN 抖动/客户端取消），标 ABORTED
app.use((req, res, next) => {
  if (req.path.startsWith('/assets')) return next();
  const start = Date.now();
  const rid = (req as any).requestId;
  res.setHeader('X-Request-Id', rid);
  const line = (tag: string) => {
    const extra: Record<string, unknown> = { ms: Date.now() - start };
    const cl = Number(req.headers['content-length']);
    if (cl > 0) extra.bytes = cl;
    logger.forReq(rid).info('http', `${req.method} ${req.originalUrl} -> ${tag}`, extra);
  };
  res.on('finish', () => line(String(res.statusCode)));
  res.on('close', () => { if (!res.writableFinished) line('ABORTED'); });
  next();
});

app.use('/api/auth', authRoutes);
app.use('/api/users', userRoutes);
app.use('/api/files', fileRoutes);
app.use('/api/folders', folderRoutes);
app.use('/api/preview', previewRoutes);

// 未知 API 路由：JSON 响应（而非 Express 默认 HTML），带追踪号
app.use('/api', (req, res) => {
  res.status(404).json({ success: false, message: `接口不存在: ${req.method} ${req.originalUrl}`, requestId: (req as any).requestId });
});

const STORAGE_PATH = process.env.FILE_STORAGE_PATH || './uploads';
app.use('/files', express.static(path.join(__dirname, '..', STORAGE_PATH)));

// 内网直连模式（无 nginx）：设 FRONTEND_DIST 后同端口直接服务前端产物 + SPA 路由回退；
// 不设则完全走原 nginx 反代模式（腾讯云），行为不变
const FRONTEND_DIST = process.env.FRONTEND_DIST;
if (FRONTEND_DIST) {
  app.use(express.static(FRONTEND_DIST));
  app.get(/^\/(?!api|files|p).*/, (_req, res) => {
    res.sendFile(path.join(FRONTEND_DIST, 'index.html'));
  });
}

// 分享卡片修复：钉钉/微信的爬虫不执行 JS，读的是 HTML 里的固定 <title>（曾一直是
// 一个历史遗留的固定标题）。这里服务端按 shortId 查名注入 title/og，卡片即显示原型名。
// 前端 index 路径：公司服务器 = FRONTEND_DIST，腾讯云 = FRONTEND_INDEX（nginx 目录副本）
const INDEX_HTML_PATH = process.env.FRONTEND_INDEX || (FRONTEND_DIST ? path.join(FRONTEND_DIST, 'index.html') : null);
if (INDEX_HTML_PATH) {
  app.get('/p/:shortId', async (req, res) => {
    let title = 'ProtoHub 原型分享';
    try {
      const file = await findFileByShortId(req.params.shortId);
      if (file) title = `${file.name} · ProtoHub`;
    } catch { /* 查不到用兜底标题 */ }
    const safeTitle = title.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    try {
      let html = fs.readFileSync(INDEX_HTML_PATH, 'utf8');
      html = html.replace(/<title>[^<]*<\/title>/, `<title>${safeTitle}</title>`);
      if (/property="og:title"/.test(html)) {
        html = html.replace(/property="og:title" content="[^"]*"/, `property="og:title" content="${safeTitle}"`);
      } else {
        html = html.replace('</head>', `  <meta property="og:title" content="${safeTitle}" />\n  <meta property="og:description" content="点击查看原型" />\n</head>`);
      }
      res.type('html').send(html);
    } catch {
      res.status(500).json({ success: false, message: '页面读取失败' });
    }
  });
}

app.get('/', (req, res) => {
  res.json({ success: true, message: 'ProtoHub API is running' });
});

app.use(errorHandler);

app.listen(PORT, () => {
  console.log(`Server is running on port ${PORT}`);
});
