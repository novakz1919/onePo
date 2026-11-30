// 固定窗口限流：按 bucket（动作 + 客户端 IP）在 D1 里计数。
// 窗口状态存 rate_limits 单行（window_start/count），读写各一次；
// 并发窗口内可能少计数（最后写入者胜），用于防刷足够，且不引入额外锁。
// 过期行由 custom-worker.ts 的 purgeDeleted 顺带清理。

import { executeOn, nowMs, queryOneOn } from "@/lib/db";

export interface RateWindowState {
  windowStart: number;
  count: number;
}

/** 推进窗口：无历史或已过期则开新窗口（count=1），否则累加 */
export function advanceWindow(prev: RateWindowState | null, now: number, windowMs: number): RateWindowState {
  if (!prev || now - prev.windowStart >= windowMs) return { windowStart: now, count: 1 };
  return { windowStart: prev.windowStart, count: prev.count + 1 };
}

export interface RateLimitConfig {
  limit: number;
  windowMs: number;
}

/** 各写接口限额（10 分钟内）：评论/留言 6 次，点赞 30 次 */
export const RATE_LIMITS = {
  comment: { limit: 6, windowMs: 10 * 60 * 1000 },
  message: { limit: 6, windowMs: 10 * 60 * 1000 },
  like: { limit: 30, windowMs: 10 * 60 * 1000 },
} as const;

/** 客户端 IP：Cloudflare 边缘注入的 cf-connecting-ip；缺省归入 "unknown" 桶（本地/直连） */
export function clientIpOf(request: Request): string {
  return request.headers.get("cf-connecting-ip") ?? "unknown";
}

/**
 * 计数并判定是否放行。超限时 retryAfterSec 为当前窗口剩余秒数（≥1），供 Retry-After 头。
 */
export async function checkRateLimit(
  env: CloudflareEnv,
  action: keyof typeof RATE_LIMITS,
  request: Request,
): Promise<{ allowed: boolean; retryAfterSec: number }> {
  const cfg = RATE_LIMITS[action];
  const bucket = `${action}:${clientIpOf(request)}`;
  const now = nowMs();
  const prev = await queryOneOn<RateWindowState>(
    env.DB,
    "SELECT window_start AS windowStart, count FROM rate_limits WHERE bucket = ?",
    [bucket],
  );
  const next = advanceWindow(prev, now, cfg.windowMs);
  await executeOn(
    env.DB,
    "INSERT INTO rate_limits (bucket, window_start, count) VALUES (?, ?, ?) ON CONFLICT(bucket) DO UPDATE SET window_start = excluded.window_start, count = excluded.count",
    [bucket, next.windowStart, next.count],
  );
  const allowed = next.count <= cfg.limit;
  const retryAfterSec = allowed ? 0 : Math.max(1, Math.ceil((next.windowStart + cfg.windowMs - now) / 1000));
  return { allowed, retryAfterSec };
}
