// POST /api/public/email/send-code → 向指定邮箱发送 6 位验证码（游客证明邮箱所有权用）。
// body { email, token? }
//
// 顺序即防护层次：
//  1) 邮箱格式校验 → 400；
//  2) 按 IP 限流 5 次/10 分钟 → 429（Retry-After）；
//  3) SMTP 未配置 / 缺签名密钥 → 503 code=email_verify_unavailable（前端按「不可验证」处理）；
//  4) Turnstile（每次发码都必须过：没有免验 Cookie；缺 token → 403 turnstile_required）→ 后续限流/发信；
//  5) 按邮箱的重发冷却（60 秒）与每小时上限（5 封）→ 429；
//  6) 生成验证码 → 落库（只存带服务端密钥的 HMAC）→ 同步发信；发信失败即作废本次验证码 → 503。
// 同步发信（不用 waitUntil）：验证码是否真的发出必须反馈给访客，否则前端只能让用户干等。

import { getCloudflareContext } from "@opennextjs/cloudflare";
import type { NextRequest } from "next/server";

import { nowMs } from "@/lib/db";
import { fail, failWithCode, internalError, ok, readJson } from "@/lib/http";
import { sendSiteMail, visitorCodeMail } from "@/lib/mailer";
import { RATE_LIMITS, attemptRateLimit, checkRateLimit } from "@/lib/rate";
import { readSettingsMap, smtpConfigured } from "@/lib/settings";
import { TurnstileError, verifyTurnstile } from "@/lib/turnstile";
import { emailError, isRecord, normalizeEmail } from "@/lib/validate";
import {
  EMAIL_CODE_TTL_MS,
  EMAIL_OK_TTL_SECONDS,
  EMAIL_RESEND_COOLDOWN_MS,
  createEmailCode,
  deleteEmailCodes,
  hashEmailCode,
  latestEmailCode,
  makeEmailCode,
  signingSecret,
} from "@/lib/visitor-verify";

export async function POST(request: NextRequest): Promise<Response> {
  const { env } = await getCloudflareContext();
  try {
    const body = await readJson(request);
    const rawEmail = isRecord(body) && typeof body.email === "string" ? body.email : "";
    if (rawEmail.trim().length === 0) return fail(400, "请填写邮箱");
    if (emailError(rawEmail)) return fail(400, "邮箱格式不正确");
    const email = normalizeEmail(rawEmail);

    const rl = await checkRateLimit(env, "emailCodeSend", request);
    if (!rl.allowed) return fail(429, "操作过于频繁，请稍后再试", { "Retry-After": String(rl.retryAfterSec) });
    // 同一 IP 每日上限：验证码必须发到访客自己的邮箱，限制总量避免站点 SMTP 被当作对外发信通道
    const daily = await checkRateLimit(env, "emailCodeSendDaily", request);
    if (!daily.allowed) {
      return fail(429, "今日获取验证码次数过多，请明天再试", { "Retry-After": String(daily.retryAfterSec) });
    }

    const map = await readSettingsMap(env.DB);
    const secret = signingSecret(env);
    if (!secret || !smtpConfigured(map)) {
      // 缺 SMTP 或签名密钥：写接口此时会走降级流程（Turnstile + 强制待审核），这里只是兜底
      return failWithCode(503, "站点邮箱验证暂不可用（缺邮件服务或安全密钥）", "email_verify_unavailable");
    }

    const token = isRecord(body) && typeof body.token === "string" ? body.token : null;
    try {
      // 每次发码都必须真的过一遍 Turnstile（无免验 Cookie）
      await verifyTurnstile(token, request);
    } catch (err) {
      if (err instanceof TurnstileError) {
        if (err.kind === "required") return failWithCode(403, "请先完成人机验证", "turnstile_required");
        return err.kind === "failed" ? fail(400, "人机验证失败") : fail(503, "人机验证未配置");
      }
      return internalError(err);
    }

    const now = nowMs();
    const latest = await latestEmailCode(env.DB, email);
    if (latest && now - latest.created_at < EMAIL_RESEND_COOLDOWN_MS) {
      const waitSec = Math.max(1, Math.ceil((EMAIL_RESEND_COOLDOWN_MS - (now - latest.created_at)) / 1000));
      return fail(429, `请 ${waitSec} 秒后再获取验证码`, { "Retry-After": String(waitSec) });
    }
    // 按邮箱的每小时上限（独立于 IP 维度：换 IP 也不能对同一邮箱刷码）
    const hourly = await attemptRateLimit(env, `emailCodeHourly:${email}`, RATE_LIMITS.emailCodeHourly);
    if (!hourly.allowed) {
      return fail(429, "该邮箱获取验证码过于频繁，请稍后再试", { "Retry-After": String(hourly.retryAfterSec) });
    }

    const code = makeEmailCode();
    await createEmailCode(env.DB, email, await hashEmailCode(secret, email, code), now);
    const sent = await sendSiteMail(
      env,
      email,
      visitorCodeMail(
        { siteName: map.get("site_name") ?? "", siteUrl: `https://${new URL(request.url).host}` },
        code,
      ),
      map.get("site_name") || "博客",
    );
    if (!sent) {
      // 发信失败：作废本次验证码，避免「收到提示但邮箱里没码」的悬空行
      await deleteEmailCodes(env.DB, email);
      return failWithCode(503, "验证码发送失败，请稍后再试", "email_send_failed");
    }
    return ok({
      ok: true,
      resendAfterSec: Math.ceil(EMAIL_RESEND_COOLDOWN_MS / 1000),
      expiresInSec: Math.ceil(EMAIL_CODE_TTL_MS / 1000),
      sessionDays: Math.round(EMAIL_OK_TTL_SECONDS / 86400),
    });
  } catch (err) {
    return internalError(err);
  }
}
