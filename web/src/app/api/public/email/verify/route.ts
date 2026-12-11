// POST /api/public/email/verify → 校验验证码，成功后下发 7 天邮箱所有权 Cookie（email_ok）。
// body { email, code }
//
// 防护：按 IP 限流 10 次/10 分钟；单个验证码错误 5 次即作废（库内 attempts 计数，攻击者无法
// 靠换 IP 绕过单码可猜次数）；过期/作废/错误一律 400 + 可读文案，逼迫重新获取验证码。
// 校验成功即删该码（一次性），并签发签名 Cookie（值不可伪造、换邮箱即失配、7 天滑动续期）。

import { getCloudflareContext } from "@opennextjs/cloudflare";
import type { NextRequest } from "next/server";

import { nowMs } from "@/lib/db";
import { fail, failWithCode, internalError, ok, readJson } from "@/lib/http";
import { checkRateLimit } from "@/lib/rate";
import { emailError, isRecord, normalizeEmail } from "@/lib/validate";
import {
  EMAIL_CODE_MAX_ATTEMPTS,
  EMAIL_OK_TTL_SECONDS,
  bumpEmailCodeAttempts,
  decideEmailCodeAttempt,
  deleteEmailCode,
  emailOkSetCookie,
  hashEmailCode,
  latestEmailCode,
  signingSecret,
} from "@/lib/visitor-verify";

const RESEND_HINT = "验证码已失效或不正确，请重新获取";

export async function POST(request: NextRequest): Promise<Response> {
  const { env } = await getCloudflareContext();
  try {
    const body = await readJson(request);
    const rawEmail = isRecord(body) && typeof body.email === "string" ? body.email : "";
    const rawCode = isRecord(body) && typeof body.code === "string" ? body.code.trim() : "";
    if (rawEmail.trim().length === 0) return fail(400, "请填写邮箱");
    if (emailError(rawEmail)) return fail(400, "邮箱格式不正确");
    if (!/^\d{6}$/.test(rawCode)) return fail(400, "请输入 6 位数字验证码");
    const email = normalizeEmail(rawEmail);

    const rl = await checkRateLimit(env, "emailCodeVerify", request);
    if (!rl.allowed) return fail(429, "操作过于频繁，请稍后再试", { "Retry-After": String(rl.retryAfterSec) });

    const secret = signingSecret(env);
    if (!secret) {
      return failWithCode(503, "站点邮箱验证暂不可用（缺安全密钥）", "email_verify_unavailable");
    }

    const now = nowMs();
    const row = await latestEmailCode(env.DB, email);
    const decision = decideEmailCodeAttempt(row, await hashEmailCode(secret, email, rawCode), now);
    if (decision !== "ok") {
      if (row && decision === "mismatch") {
        await bumpEmailCodeAttempts(env.DB, row.id);
        // 注意：错满上限时**不删行**——「同邮箱 60 秒冷却」以该行的 created_at 计时，
        // 删行会让冷却失效（连错 5 次后立刻重新发码）。锁定的行由下一次 createEmailCode 覆盖。
        if (row.attempts + 1 >= EMAIL_CODE_MAX_ATTEMPTS) {
          return fail(400, "验证码错误次数过多，请重新获取");
        }
        return fail(400, "验证码不正确");
      }
      // 过期 / 已作废：清掉该行（此时冷却窗口早已过去，删行无副作用）
      if (row) await deleteEmailCode(env.DB, row.id);
      return fail(400, RESEND_HINT);
    }
    await deleteEmailCode(env.DB, row!.id);

    const setCookie = await emailOkSetCookie(env, request, email);
    if (!setCookie) {
      return failWithCode(503, "站点邮箱验证暂不可用（缺安全密钥）", "email_verify_unavailable");
    }
    return ok(
      { ok: true, email, expiresInSec: EMAIL_OK_TTL_SECONDS },
      200,
      { "Set-Cookie": setCookie },
    );
  } catch (err) {
    return internalError(err);
  }
}
