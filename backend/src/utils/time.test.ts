import assert from 'node:assert';
import { serializeTimes } from './time';

// 裸 UTC 串 → 补 Z 转 ISO
assert.deepStrictEqual(
  serializeTimes({ updated_at: '2026-08-21 02:23:54' }),
  { updated_at: '2026-08-21T02:23:54.000Z' }
);

// 已带 Z 的 ISO → 原时间归一格式
assert.deepStrictEqual(
  serializeTimes({ last_visited_at: '2026-08-12T07:50:54.850Z' }),
  { last_visited_at: '2026-08-12T07:50:54.850Z' }
);

// 带 +08:00 偏移 → 绝对时间归一
assert.deepStrictEqual(
  serializeTimes({ expire_at: '2026-08-21T10:00:00+08:00' }),
  { expire_at: '2026-08-21T02:00:00.000Z' }
);

// 嵌套：data.list[] 数组逐项转
assert.deepStrictEqual(
  serializeTimes({ success: true, data: { list: [{ created_at: '2026-07-20 01:44:19', name: 'x' }] } }),
  { success: true, data: { list: [{ created_at: '2026-07-20T01:44:19.000Z', name: 'x' }] } }
);

// 非时间字段 / null / 空串 / 数字不动
assert.deepStrictEqual(
  serializeTimes({ created_at: null, expire_at: '', name: '2026-08-21 02:23:54', id: 6 }),
  { created_at: null, expire_at: '', name: '2026-08-21 02:23:54', id: 6 }
);

// 顶层是数组也处理
assert.deepStrictEqual(
  serializeTimes([{ updated_at: '2026-08-21 02:23:54' }]),
  [{ updated_at: '2026-08-21T02:23:54.000Z' }]
);

console.log('✓ serializeTimes 全部用例通过');
