// Cloudflare Turnstile siteverify：发送邮箱验证码前的必经校验。
// SEC-001 整改后的职责划分：能否评论/留言由「已验证邮箱 Cookie」决定，能否验证邮箱由「是否通过
// Turnstile」决定——因此**每次发码都必须过 Turnstile**，不存在「解过一次就免验」的窗口
// （旧的 ts_ok 24h 免验 Cookie 已移除）。
// 站点未配 SMTP、发不了码的降级路径上，同一校验仍作为写接口的前置校验（此时内容强制待审核）。
// 无 token 抛 "required"（前端弹窗补验）。
// 无 TURNSTILE_SECRET 时：TURNSTILE_BYPASS=1 且请求来自本机且无 cf-connecting-ip 才放行（仅本地开发），
// 否则抛错转 503。生产请求恒带 cf-connecting-ip，Host 伪造 `Host: localhost` 不再生效。

import { getEnv } from "@/lib/db";
import { isLocalHost } from "@/lib/http";

const SITEVERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

export type TurnstileErrorKind = "failed" | "unconfigured" | "required";

export class TurnstileError extends Error {
  readonly kind: TurnstileErrorKind;

  constructor(kind: TurnstileErrorKind) {
    super(kind === "failed" ? "人机验证失败" : kind === "required" ? "需要人机验证" : "人机验证未配置");
    this.name = "TurnstileError";
    this.kind = kind;
  }
}

/**
 * 校验人机验证（每次调用都会真的走 siteverify，无免验态）。
 * 抛 TurnstileError：required（缺 token，前端弹窗补验）/ failed（验证失败）/ unconfigured（未配置）。
 */
export async function verifyTurnstile(token: string | null, request: Request): Promise<void> {
  const env = await getEnv();
  if (!env.TURNSTILE_SECRET) {
    // 仅本地开发旁路：本机地址 + 无 Cloudflare 边缘 IP 头（生产请求恒带 cf-connecting-ip）
    if (env.TURNSTILE_BYPASS === "1" && isLocalHost(request) && !request.headers.get("cf-connecting-ip")) return;
    throw new TurnstileError("unconfigured");
  }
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
}
