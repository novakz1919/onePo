// Cloudflare Turnstile siteverify：评论/留言写库前校验。
// 免重验：首次 siteverify 成功后由调用方给响应种 ts_ok Cookie（HttpOnly，24h）——
// 值为 `${exp}.${sig}`（exp=过期秒级时间戳，sig=HMAC-SHA256(TURNSTILE_SECRET, exp) 十六进制），
// 服务端签名防伪造（值本身不可自造）。后续请求带有效 ts_ok 即免验；
// 无 Cookie 且无 token 抛 "required"（前端弹窗补验）。
// 无 TURNSTILE_SECRET 时：TURNSTILE_BYPASS=1 且请求来自本机且无 cf-connecting-ip 才放行（仅本地开发），
// 否则抛错转 503。生产请求恒带 cf-connecting-ip，Host 伪造 `Host: localhost` 不再生效。

import { signExpHex, verifyExpSig } from "@/lib/hmac";
import { cookieOf, isLocalHost, isSecureRequest, tsOkCookieHeader } from "@/lib/http";
import { getEnv } from "@/lib/db";

const SITEVERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
const TS_OK_TTL_SECONDS = 86400;

export type TurnstileErrorKind = "failed" | "unconfigured" | "required";

export class TurnstileError extends Error {
  readonly kind: TurnstileErrorKind;

  constructor(kind: TurnstileErrorKind) {
    super(kind === "failed" ? "人机验证失败" : kind === "required" ? "需要人机验证" : "人机验证未配置");
    this.name = "TurnstileError";
    this.kind = kind;
  }
}

async function issueTsOk(secret: string): Promise<string> {
  const exp = Math.floor(Date.now() / 1000) + TS_OK_TTL_SECONDS;
  return `${exp}.${await signExpHex(secret, exp)}`;
}

/**
 * 校验人机验证。返回 { cookie } 表示本次 siteverify 通过、响应需种 ts_ok Cookie。
 * 抛 TurnstileError：required（前端补验）/ failed（验证失败）/ unconfigured（未配置）。
 */
export async function verifyTurnstile(token: string | null, request: Request): Promise<{ cookie?: string }> {
  const env = await getEnv();
  if (!env.TURNSTILE_SECRET) {
    // 仅本地开发旁路：本机地址 + 无 Cloudflare 边缘 IP 头（生产请求恒带 cf-connecting-ip）
    if (env.TURNSTILE_BYPASS === "1" && isLocalHost(request) && !request.headers.get("cf-connecting-ip")) return {};
    throw new TurnstileError("unconfigured");
  }
  // 服务端签发的免验标记：24h 内免重验（HMAC 校验，无法伪造）
  if (await verifyExpSig(env.TURNSTILE_SECRET, cookieOf(request, "ts_ok"))) return {};
  if (!token) throw new TurnstileError("required");
  const body = new URLSearchParams();
  body.set("secret", env.TURNSTILE_SECRET);
  body.set("response", token);
  const ip = request.headers.get("cf-connecting-ip");
  if (ip) {
    body.set("remoteip", ip);
  }
  try {
    const res = await fetch(SITEVERIFY_URL, { method: "POST", body });
    if (!res.ok) throw new TurnstileError("failed");
    const data = (await res.json()) as { success?: unknown; hostname?: unknown };
    if (data.success !== true) throw new TurnstileError("failed");
    // 双保险：token 的 hostname 必须与请求 host 一致（Cloudflare 侧按 widget Domain 限制校验，
    // 此处再绑定一次，防 token 跨站复用的边缘场景）
    const reqHost = new URL(request.url).host;
    if (data.hostname !== reqHost) throw new TurnstileError("failed");
  } catch (err) {
    if (err instanceof TurnstileError) throw err;
    // 网络异常时 fail closed：不允许绕过校验
    throw new TurnstileError("failed");
  }
  return { cookie: tsOkCookieHeader(await issueTsOk(env.TURNSTILE_SECRET), isSecureRequest(request)) };
}
