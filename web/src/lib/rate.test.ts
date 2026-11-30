// rate.ts 单测：固定窗口推进函数三态 + 各接口限额配置。

import assert from "node:assert/strict";
import { test } from "node:test";

import { RATE_LIMITS, advanceWindow } from "@/lib/rate";

const WINDOW_MS = 10 * 60 * 1000;

test("advanceWindow: 无历史（null）开新窗口 count=1", () => {
  assert.deepEqual(advanceWindow(null, 1_700_000_000_000, WINDOW_MS), {
    windowStart: 1_700_000_000_000,
    count: 1,
  });
});

test("advanceWindow: 窗口内累加且 windowStart 不变", () => {
  const prev = { windowStart: 1_700_000_000_000, count: 3 };
  assert.deepEqual(advanceWindow(prev, 1_700_000_000_000 + WINDOW_MS - 1, WINDOW_MS), {
    windowStart: 1_700_000_000_000,
    count: 4,
  });
});

test("advanceWindow: 恰好满窗口则重置（>= 边界）", () => {
  const prev = { windowStart: 1_700_000_000_000, count: 5 };
  assert.deepEqual(advanceWindow(prev, 1_700_000_000_000 + WINDOW_MS, WINDOW_MS), {
    windowStart: 1_700_000_000_000 + WINDOW_MS,
    count: 1,
  });
  assert.deepEqual(advanceWindow(prev, 1_700_000_000_000 + WINDOW_MS + 5_000, WINDOW_MS), {
    windowStart: 1_700_000_000_000 + WINDOW_MS + 5_000,
    count: 1,
  });
});

test("RATE_LIMITS: comment/message/like 三键，limit 与 windowMs 为正整数", () => {
  assert.deepEqual(Object.keys(RATE_LIMITS).sort(), ["comment", "like", "message"]);
  for (const [action, cfg] of Object.entries(RATE_LIMITS)) {
    assert.ok(Number.isInteger(cfg.limit) && cfg.limit > 0, `${action}.limit 必须为正整数`);
    assert.ok(Number.isInteger(cfg.windowMs) && cfg.windowMs > 0, `${action}.windowMs 必须为正整数`);
  }
});
