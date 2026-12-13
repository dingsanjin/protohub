import { Request, Response, NextFunction } from 'express';
import { serializeTimes } from '../utils/time';

// 响应出口统一把 DB 时间串转成带 Z 的 ISO（绝对时间），前端 dayjs 直接按本地时区显示
export function isoTimeMiddleware(_req: Request, res: Response, next: NextFunction): void {
  const originalJson = res.json.bind(res);
  (res as any).json = (body: unknown) => originalJson(serializeTimes(body));
  next();
}
