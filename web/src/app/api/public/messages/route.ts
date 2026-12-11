// GET /api/public/messages?page=N（仅已审核）；POST /api/public/messages（游客留言/回复，待审核 + 邮箱验证）
// 停用（guestbook_on=0）→ GET 与 POST 都 404。
//
// 邮箱所有权门禁（SEC-001 整改，与评论一致）：email 必填；
// 带有效 email_ok Cookie 且邮箱一致 → 免人机验证、免验证码（名下已有已审核内容则自动公开）；
// 未验证且已配 SMTP → 403 code=email_unverified；未验证且未配 SMTP → 降级 Turnstile + 强制待审核。
// POST 防护：非站长（或跨站）请求按 IP 限流 6 次/10 分钟；60 秒内同人同帖不重复通知与发信。
// body.parentId：回复目标（本页任意未删除已审核留言/回复）；回复挂到其所属顶级留言下。

import { getCloudflareContext } from "@opennextjs/cloudflare";
import type { NextRequest } from "next/server";

import { isAdminRequest, isCrossSiteRequest } from "@/lib/admin";
import { emailColumnsFor, emailOfRow } from "@/lib/email-store";
import { emailToHash } from "@/lib/gravatar";
import { fail, failWithCode, internalError, ok, pageFrom, paged, readJson } from "@/lib/http";
import { messageToJson, toBool } from "@/lib/json";
import { adminNewItemMail, sendSiteMail, visitorReplyMail } from "@/lib/mailer";
import { addNotification, commentSnippet, hasRecentNotification } from "@/lib/notify";
import { insertMessage, listMessagesPage, messagesToApi, resolveMessageReplyTarget } from "@/lib/messages";
import { checkRateLimit } from "@/lib/rate";
import { readSettingsMap, smtpConfigured } from "@/lib/settings";
import { TurnstileError, verifyTurnstile } from "@/lib/turnstile";
import { isRecord, normalizeEmail, parseVisitorFields } from "@/lib/validate";
import { emailOkSetCookie, readVerifiedEmail, signingSecret } from "@/lib/visitor-verify";

/** 通知/站长邮件去重窗口：同人同帖 60 秒内只通知一次 */
const NOTIFY_DEDUPE_MS = 60_000;

export async function GET(request: NextRequest): Promise<Response> {
  const { env } = await getCloudflareContext();
  try {
    const map = await readSettingsMap(env.DB);
    if (!toBool(map.get("guestbook_on"))) return fail(404, "页面不存在");
    const page = pageFrom(request.nextUrl.searchParams);
    const { rows, replies, total } = await listMessagesPage(env.DB, page, false);
    return ok(paged(messagesToApi(rows, replies), page, total));
  } catch (err) {
    return internalError(err);
  }
}

export async function POST(request: NextRequest): Promise<Response> {
  const { env, ctx: execCtx } = await getCloudflareContext();
  try {
    const map = await readSettingsMap(env.DB);
    if (!toBool(map.get("guestbook_on"))) return fail(404, "页面不存在");
    const body = await readJson(request);
    const parsed = parseVisitorFields(body);
    if (typeof parsed === "string") return fail(400, parsed);
    const token = isRecord(body) && typeof body.token === "string" ? body.token : null;
    // 站长且请求同源 → 跳过邮箱验证与限流。
    // 跨站请求必须过门禁：Access Cookie 为 SameSite=None，跨站请求同样会被注入
    // Cf-Access-Jwt-Assertion 头（isAdminRequest 会误判为站长），此处必须补同源判定。
    const admin = (await isAdminRequest(request)) && !isCrossSiteRequest(request);
    if (!admin) {
      const rl = await checkRateLimit(env, "message", request);
      if (!rl.allowed) return fail(429, "操作过于频繁，请稍后再试", { "Retry-After": String(rl.retryAfterSec) });
    }
    let setCookie: string | undefined;
    const verifiedEmail = admin ? null : await readVerifiedEmail(request, env);
    const emailVerified = verifiedEmail !== null && verifiedEmail === normalizeEmail(parsed.email);
    // 「邮箱验证是否可用」= SMTP 已配（能发码）且签名密钥已配（能签 Cookie）。
    // 两者缺一都签不出 Cookie，此时必须走降级流程，否则访客会陷入「403 要验证 → 验证不了」的死循环。
    const canVerifyEmail = smtpConfigured(map) && signingSecret(env) !== null;
    if (!admin) {
      if (emailVerified) {
        // 有效期内回访：滑动续期 7 天
        setCookie = (await emailOkSetCookie(env, request, parsed.email)) ?? undefined;
      } else if (canVerifyEmail) {
        return failWithCode(403, "请先验证邮箱所有权", "email_unverified");
      } else {
        // 降级：站点缺 SMTP 或签名密钥，无法发送/签发验证结果 → 旧流程（Turnstile），内容强制待审核
        try {
          await verifyTurnstile(token, request);
        } catch (err) {
          if (err instanceof TurnstileError) {
            if (err.kind === "required") return failWithCode(403, "请先完成人机验证", "turnstile_required");
            return err.kind === "failed" ? fail(400, "人机验证失败") : fail(503, "人机验证未配置");
          }
          return internalError(err);
        }
      }
    }
    // 回复对象：本页任意未删除已审核留言（可回复留言/回复）；回复挂到其所属顶级留言下
    let parentId: number | null = null;
    let replyToId: number | null = null;
    let replyTarget: { emailEnc: string | null; emailPlain: string | null } | null = null;
    if (isRecord(body)) {
      const rawParent = body.parentId;
      if (rawParent !== undefined && rawParent !== null) {
        if (typeof rawParent !== "number" || !Number.isInteger(rawParent) || rawParent <= 0) {
          return fail(400, "回复对象无效");
        }
        const resolved = await resolveMessageReplyTarget(env.DB, rawParent, true);
        if (!resolved) return fail(400, "回复对象无效");
        replyToId = resolved.target.id;
        parentId = resolved.topParentId;
        replyTarget = { emailEnc: resolved.target.email_enc, emailPlain: resolved.target.email_plain };
      }
    }
    // 邮箱只落密文列（SEC-006）；归一化 + md5 得到白名单/归组用的哈希
    const emailHash = emailToHash(parsed.email);
    const emailColumns = await emailColumnsFor(env, parsed.email);
    const row = await insertMessage(env.DB, {
      name: parsed.name,
      emailHash,
      emailEnc: emailColumns.emailEnc,
      emailPlain: emailColumns.emailPlain,
      emailVerified,
      website: parsed.website,
      md: parsed.md,
      parentId,
      replyToId,
      isAdmin: false,
    });
    const host = new URL(request.url).host;
    // 自动通过（白名单）的回复：立即邮件通知被回复者；待审核的回复在站长审核通过时通知（见 approve 路由）
    const replyTargetEmail = replyTarget
      ? await emailOfRow(env, { email_enc: replyTarget.emailEnc, email_plain: replyTarget.emailPlain })
      : null;
    if (replyToId !== null && row.approved === 1 && replyTargetEmail) {
      execCtx.waitUntil(
        (async () => {
          await sendSiteMail(
            env,
            replyTargetEmail,
            visitorReplyMail(
              { siteName: map.get("site_name") ?? "", siteUrl: host },
              "留言",
              parsed.name,
              parsed.md,
              `https://${host}/guestbook`,
            ),
            map.get("site_name") ?? "博客",
          );
        })(),
      );
    }
    // 通知与站长邮件合并门控：60 秒内同人同帖只通知/发信一次（防连点与快速重试）
    const recent = await hasRecentNotification(
      env,
      { type: "message", postId: 0, actorName: parsed.name },
      NOTIFY_DEDUPE_MS,
    );
    if (!recent) {
      // 站内通知（待审核，站长据此知道有新内容）；失败不返回 500（避免客户端重试重复提交）
      try {
        await addNotification(env, {
          type: "message",
          postId: 0,
          actorName: parsed.name,
          snippet: commentSnippet(parsed.md),
          // 归组键 = 邮箱哈希（SEC-006：通知表也不留明文邮箱）
          visitorKey: emailHash,
        });
      } catch (err) {
        console.error("message notification failed:", err);
      }
      // 邮件通知站长（尽力而为）
      const notifyEmail = (map.get("notify_email") ?? "").trim();
      if (notifyEmail) {
        execCtx.waitUntil(
          (async () => {
            await sendSiteMail(
              env,
              notifyEmail,
              adminNewItemMail(
                { siteName: map.get("site_name") ?? "", siteUrl: host },
                parentId === null ? "留言" : "回复",
                parsed.name,
                parsed.md,
                `https://${host}/guestbook`,
                row.approved === 0,
              ),
              map.get("site_name") ?? "博客",
            );
          })(),
        );
      }
    }
    return ok(messageToJson(row), 201, setCookie ? { "Set-Cookie": setCookie } : undefined);
  } catch (err) {
    return internalError(err);
  }
}
