// DB 时间列两种格式混存：SQLite CURRENT_TIMESTAMP 的 UTC 裸串（"2026-08-21 02:23:54"，
// 无时区标记），以及 last_visited_at / 前端提交 expire_at 的带 Z ISO。
// 裸串被前端 dayjs 当浏览器本地时间解析会差时区（UTC+8 下显示早 8 小时）。
// 出口统一转绝对时间 ISO：裸串按 UTC 补 Z，已是 ISO 的归一格式。迁移任何时区的服务器显示都正确。
const TIME_KEYS = new Set(['created_at', 'updated_at', 'expire_at', 'last_visited_at']);

function toIso(value: string): string {
  // 已带时区标记（Z 或 ±hh:mm）→ 按绝对时间归一
  if (/[Zz]$|[+-]\d{2}:?\d{2}$/.test(value)) {
    return new Date(value).toISOString();
  }
  // 裸串 → 视为 UTC（SQLite CURRENT_TIMESTAMP 语义）
  return new Date(value.replace(' ', 'T') + 'Z').toISOString();
}

// 递归把对象/数组里时间字段的值转 ISO，其余原样返回
export function serializeTimes(payload: unknown): unknown {
  if (Array.isArray(payload)) return payload.map(serializeTimes);
  if (payload && typeof payload === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(payload)) {
      if (TIME_KEYS.has(k) && typeof v === 'string' && v) {
        out[k] = toIso(v);
      } else {
        out[k] = serializeTimes(v);
      }
    }
    return out;
  }
  return payload;
}
