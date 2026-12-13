import { Request, Response, NextFunction } from 'express';
import { MulterError } from 'multer';
import { logger } from '../utils/logger';

// 全局错误处理器：所有未捕获异常的最终出口。
// - multer（上传）错误翻译成人话，返回 400
// - 其他错误记完整堆栈，返回 500 + requestId（浏览器可见，凭它到日志里对账）
export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction) {
  const rid = (req as any).requestId as string | undefined;
  const log = logger.forReq(rid || '-');

  if (err instanceof MulterError) {
    const msg = err.code === 'LIMIT_FILE_SIZE'
      ? '文件超过 500MB 上限'
      : err.code === 'LIMIT_UNEXPECTED_FILE'
        ? `上传字段名不对（期望 file，收到 ${err.field}）`
        : `上传处理失败: ${err.code}`;
    log.warn('multer', msg, { code: err.code, field: err.field });
    return res.status(400).json({ success: false, message: msg, requestId: rid });
  }

  log.error('uncaught', '未捕获异常', { err });

  if (err instanceof Error) {
    return res.status(500).json({
      success: false,
      message: err.message || '服务器内部错误',
      requestId: rid,
    });
  }

  return res.status(500).json({
    success: false,
    message: '服务器内部错误',
    requestId: rid,
  });
}
