// rate.ts 单测：单语句原子计数（SEC-005）的判定、bucket 归属与各接口限额配置。
// D1 桩模拟两种驱动行为：RETURNING 回传行（正常）与不回传（回查兜底）。

import assert from "node:assert/strict";
import { test } from "node:test";

import { RATE_LIMITS, attemptRateLimit, checkRateLimit } from "@/lib/rate";

interface WindowRow {
  count: number;
  window_start: number;
}

/** 轻量 D1 桩：run() 记录 upsert 的 SQL/绑定参数，并按 returning 回传行；first() 返回 fallback 行。 */
function stubEnv(opts: { returning?: WindowRow | null; fallback?: WindowRow | null } = {}) {
  const writes: unknown[][] = [];
  const sqls: string[] = [];
  const db = {
    prepare(sql: string) {
      sqls.push(sql);
      return {
        bind(...params: unknown[]) {
          return {
            first: async () => opts.fallback ?? null,
            all: async () => ({ results: [] }),
            run: async () => {
              writes.push(params);
              return { results: opts.returning ? [opts.returning] : [] };
            },
          };
        },
      };
    },
  };
  return { env: { DB: db } as unknown as CloudflareEnv, writes, sqls };
}

test("RATE_LIMITS: 七类键（含邮箱验证码三档），limit 与 windowMs 为正整数", () => {
  assert.deepEqual(Object.keys(RATE_LIMITS).sort(), [
    "comment",
    "emailCodeHourly",
    "emailCodeSend",
    "emailCodeSendDaily",
    "emailCodeVerify",
    "like",
    "message",
  ]);
  for (const [action, cfg] of Object.entries(RATE_LIMITS)) {
    assert.ok(Number.isInteger(cfg.limit) && cfg.limit > 0, `${action}.limit 必须为正整数`);
    assert.ok(Number.isInteger(cfg.windowMs) && cfg.windowMs > 0, `${action}.windowMs 必须为正整数`);
  }
  // 邮箱验证码比普通写接口更严格：发码 5 次/10 分钟、同 IP 每日 20 次、校验 10 次/10 分钟、按邮箱 5 次/小时
  assert.equal(RATE_LIMITS.emailCodeSend.limit, 5);
  assert.equal(RATE_LIMITS.emailCodeVerify.limit, 10);
  assert.deepEqual({ ...RATE_LIMITS.emailCodeSendDaily }, { limit: 20, windowMs: 24 * 60 * 60 * 1000 });
  assert.deepEqual({ ...RATE_LIMITS.emailCodeHourly }, { limit: 5, windowMs: 60 * 60 * 1000 });
});

test("attemptRateLimit: 单语句原子递增（ON CONFLICT DO UPDATE + RETURNING），窗口内计数直接判定", async () => {
  const now = Date.now();
  const { env, writes, sqls } = stubEnv({ returning: { count: 6, window_start: now - 1_000 } });
  const result = await attemptRateLimit(env, "emailCodeHourly:a@b.com", RATE_LIMITS.emailCodeHourly, now);
  assert.equal(result.allowed, false, "第 6 次发送应被拒");
  // 窗口剩余 = (now-1000) + 1h - now = 3599000ms → 3599s
  assert.equal(result.retryAfterSec, 3599, "必须给准确的 Retry-After");
  assert.equal(writes[0][0], "emailCodeHourly:a@b.com");
  assert.equal(writes[0][1], now, "新窗口起点 = 本次请求时间");
  assert.equal(writes[0][2], now - RATE_LIMITS.emailCodeHourly.windowMs, "过期判定阈值");
  assert.equal(writes[0][3], now - RATE_LIMITS.emailCodeHourly.windowMs);
  const upsert = sqls.find((s) => s.includes("ON CONFLICT(bucket) DO UPDATE")) as string;
  assert.ok(upsert, "必须用单语句 upsert 完成读-改-写");
  assert.ok(upsert.includes("RETURNING count, window_start"), "必须回读递增后的计数");
});

test("attemptRateLimit: 未超限放行且 retryAfterSec=0", async () => {
  const now = Date.now();
  const { env } = stubEnv({ returning: { count: 1, window_start: now } });
  assert.deepEqual(await attemptRateLimit(env, "comment:1.2.3.4", RATE_LIMITS.comment), {
    allowed: true,
    retryAfterSec: 0,
  });
});

test("attemptRateLimit: 驱动未回传 RETURNING 行时回查兜底（只可能更严）", async () => {
  const now = Date.now();
  const allowed = await attemptRateLimit(
    { DB: stubEnv({ returning: null, fallback: { count: 1, window_start: now } }).env.DB } as unknown as CloudflareEnv,
    "comment:1.2.3.4",
    RATE_LIMITS.comment,
    now,
  );
  assert.deepEqual(allowed, { allowed: true, retryAfterSec: 0 });

  const denied = await attemptRateLimit(
    {
      DB: stubEnv({
        returning: null,
        fallback: { count: RATE_LIMITS.comment.limit + 1, window_start: now - 5_000 },
      }).env.DB,
    } as unknown as CloudflareEnv,
    "comment:1.2.3.4",
    RATE_LIMITS.comment,
    now,
  );
  assert.equal(denied.allowed, false);
  assert.equal(denied.retryAfterSec, 595, "剩余窗口 = 600s - 5s");
});

test("checkRateLimit: bucket = 动作:客户端 IP（缺 cf-connecting-ip 归入 unknown）", async () => {
  const now = Date.now();
  const { env, writes } = stubEnv({ returning: { count: 1, window_start: now } });
  const request = new Request("https://site.example/api/public/messages", { method: "POST" });
  const result = await checkRateLimit(env, "message", request);
  assert.deepEqual(result, { allowed: true, retryAfterSec: 0 });
  assert.equal(writes[0][0], "message:unknown");

  const { env: env2, writes: writes2 } = stubEnv({ returning: { count: 1, window_start: now } });
  const withIp = new Request("https://site.example/api/public/messages", {
    method: "POST",
    headers: { "cf-connecting-ip": "203.0.113.7" },
  });
  await checkRateLimit(env2, "message", withIp);
  assert.equal(writes2[0][0], "message:203.0.113.7");
});
