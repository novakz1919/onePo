// 固定窗口限流：按 bucket（动作 + 客户端 IP，或自定义维度）在 D1 里原子计数。
//
// SEC-005 整改：原实现是「SELECT → 内存累加 → INSERT ... ON CONFLICT DO UPDATE」，
// 并发请求同时读到旧值时各自写回同一个 count，导致实际提交数远大于库里计数（限流形同虚设）。
// 现在改为**单语句原子递增并回读**：每个请求都拿到自己那次递增后的 count，
// 以 RETURNING 的结果判定是否超限，不再有读-改-写窗口。
//
// 过期行由 custom-worker.ts 的 purgeDeleted 顺带清理。

import { executeOn, nowMs, queryOneOn } from "@/lib/db";

export interface RateLimitConfig {
  limit: number;
  windowMs: number;
}

/** 各写接口限额：评论/留言 6 次、点赞 30 次、发码 5 次、校验 10 次（均 10 分钟、按客户端 IP）；
    emailCodeSendDaily 为同一 IP 的每日发码上限（防止把站点的 SMTP 变成对外发信通道）；
    emailCodeHourly 例外：窗口 1 小时且**按邮箱**计数（bucket 由调用方给出，见
    app/api/public/email/send-code/route.ts 的 `emailCodeHourly:<邮箱>`，防对同一邮箱反复发码）。 */
export const RATE_LIMITS = {
  comment: { limit: 6, windowMs: 10 * 60 * 1000 },
  message: { limit: 6, windowMs: 10 * 60 * 1000 },
  like: { limit: 30, windowMs: 10 * 60 * 1000 },
  emailCodeSend: { limit: 5, windowMs: 10 * 60 * 1000 },
  emailCodeSendDaily: { limit: 20, windowMs: 24 * 60 * 60 * 1000 },
  emailCodeVerify: { limit: 10, windowMs: 10 * 60 * 1000 },
  emailCodeHourly: { limit: 5, windowMs: 60 * 60 * 1000 },
} as const;

/** 客户端 IP：Cloudflare 边缘注入的 cf-connecting-ip；缺省归入 "unknown" 桶（本地/直连） */
export function clientIpOf(request: Request): string {
  return request.headers.get("cf-connecting-ip") ?? "unknown";
}

interface RateRow {
  count: number;
  window_start: number;
}

/**
 * 原子计数 SQL：窗口内 count+1；窗口过期则重置为 1 并换新窗口起点。
 * DO UPDATE 里的 window_start / count 是**更新前**的旧值（SQLite 语义），两个 CASE 因此口径一致：
 * 用旧 window_start 判断是否过期，过期时 count 归 1 且 window_start 换成 now。
 */
const UPSERT_SQL =
  "INSERT INTO rate_limits (bucket, window_start, count) VALUES (?, ?, 1) " +
  "ON CONFLICT(bucket) DO UPDATE SET " +
  "count = CASE WHEN window_start <= ? THEN 1 ELSE count + 1 END, " +
  "window_start = CASE WHEN window_start <= ? THEN excluded.window_start ELSE window_start END " +
  "RETURNING count, window_start";

/**
 * 按给定 bucket 计数并判定是否放行（IP 维度之外的自定义维度也走这里，保证窗口语义一致）。
 * 超限时 retryAfterSec 为当前窗口剩余秒数（≥1），供 Retry-After 头。
 * now 参数仅供测试注入（生产恒取 nowMs()），避免断言跨越两次取时。
 */
export async function attemptRateLimit(
  env: CloudflareEnv,
  bucket: string,
  cfg: RateLimitConfig,
  now: number = nowMs(),
): Promise<{ allowed: boolean; retryAfterSec: number }> {
  const cutoff = now - cfg.windowMs;
  const res = await executeOn(env.DB, UPSERT_SQL, [bucket, now, cutoff, cutoff]);
  // D1 的 RETURNING 行随写语句返回在 res.results[0]；个别驱动版本不回传时回查一次
  // （并发下可能读到更大的 count，只会更严不会更松）。
  const row =
    (res.results?.[0] as RateRow | undefined) ??
    (await queryOneOn<RateRow>(env.DB, "SELECT count, window_start FROM rate_limits WHERE bucket = ?", [bucket]));
  const count = row?.count ?? 1;
  const windowStart = row?.window_start ?? now;
  const allowed = count <= cfg.limit;
  const retryAfterSec = allowed ? 0 : Math.max(1, Math.ceil((windowStart + cfg.windowMs - now) / 1000));
  return { allowed, retryAfterSec };
}

/**
 * 计数并判定是否放行（bucket = 动作 + 客户端 IP）。超限时 retryAfterSec 为当前窗口剩余秒数（≥1）。
 */
export async function checkRateLimit(
  env: CloudflareEnv,
  action: keyof typeof RATE_LIMITS,
  request: Request,
): Promise<{ allowed: boolean; retryAfterSec: number }> {
  return attemptRateLimit(env, `${action}:${clientIpOf(request)}`, RATE_LIMITS[action]);
}
