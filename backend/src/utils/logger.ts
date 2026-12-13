// 统一日志出口：单行结构化输出，方便 docker logs / pm2 logs 检索。
// 零依赖（公司服务器无法 npm install），格式：时间 级别 [reqId] 位置 - 消息 + 附加字段
type Extra = Record<string, unknown>;

function line(level: string, reqId: string | undefined, where: string, msg: string, extra?: Extra) {
  const ts = new Date().toISOString();
  const rid = reqId ? ` [#${reqId}]` : '';
  const tail = extra && Object.keys(extra).length
    ? ' ' + JSON.stringify(extra, (_k, v) => (v instanceof Error ? { name: v.name, message: v.message, stack: v.stack } : v))
    : '';
  const out = `${ts} ${level}${rid} ${where} - ${msg}${tail}`;
  if (level === 'ERROR') console.error(out);
  else if (level === 'WARN') console.warn(out);
  else console.log(out);
}

export const logger = {
  info: (where: string, msg: string, extra?: Extra) => line('INFO', undefined, where, msg, extra),
  warn: (where: string, msg: string, extra?: Extra) => line('WARN', undefined, where, msg, extra),
  error: (where: string, msg: string, extra?: Extra) => line('ERROR', undefined, where, msg, extra),
  /** 带请求上下文（reqId）的日志 */
  forReq: (reqId: string) => ({
    info: (where: string, msg: string, extra?: Extra) => line('INFO', reqId, where, msg, extra),
    warn: (where: string, msg: string, extra?: Extra) => line('WARN', reqId, where, msg, extra),
    error: (where: string, msg: string, extra?: Extra) => line('ERROR', reqId, where, msg, extra),
  }),
};

/** 控制器里直接用：reqLog(req).error('位置', '消息', {err}) */
export function reqLog(req: unknown) {
  const rid = (req as any)?.requestId as string | undefined;
  return logger.forReq(rid || '-');
}
