// GET /api/public/messages?page=N（仅已审核）；POST /api/public/messages（游客留言，待审核 + Turnstile）
// 停用（guestbook_on=0）→ GET 与 POST 都 404。
// POST 防护：非站长（或跨站）请求按 IP 限流 6 次/10 分钟；60 秒内同人同帖不重复通知与发信。

import { getCloudflareContext } from "@opennextjs/cloudflare";
import type { NextRequest } from "next/server";

import { isAdminRequest, isCrossSiteRequest } from "@/lib/admin";
import { emailToHash } from "@/lib/gravatar";
import { fail, failWithCode, internalError, ok, pageFrom, paged, readJson } from "@/lib/http";
import { messageToJson, toBool } from "@/lib/json";
import { adminNewItemMail, sendSiteMail } from "@/lib/mailer";
import { addNotification, commentSnippet, hasRecentNotification } from "@/lib/notify";
import { insertMessage, listMessagesPage, messagesToApi } from "@/lib/messages";
import { checkRateLimit } from "@/lib/rate";
import { readSettingsMap } from "@/lib/settings";
import { TurnstileError, verifyTurnstile } from "@/lib/turnstile";
import { isRecord, parseVisitorFields } from "@/lib/validate";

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
    // 站长且请求同源 → 跳过 Turnstile 与限流。
    // 跨站请求必须过验证：Access Cookie 为 SameSite=None，跨站请求同样会被注入
    // Cf-Access-Jwt-Assertion 头（isAdminRequest 会误判为站长），此处必须补同源判定。
    const admin = (await isAdminRequest(request)) && !isCrossSiteRequest(request);
    const skipTurnstile = admin;
    if (!admin) {
      const rl = await checkRateLimit(env, "message", request);
      if (!rl.allowed) return fail(429, "操作过于频繁，请稍后再试", { "Retry-After": String(rl.retryAfterSec) });
    }
    let setCookie: string | undefined;
    if (!skipTurnstile) {
      try {
        const result = await verifyTurnstile(token, request);
        setCookie = result.cookie;
      } catch (err) {
        if (err instanceof TurnstileError) {
          if (err.kind === "required") return failWithCode(403, "请先完成人机验证", "turnstile_required");
          return err.kind === "failed" ? fail(400, "人机验证失败") : fail(503, "人机验证未配置");
        }
        return internalError(err);
      }
    }
    const row = await insertMessage(env.DB, {
      name: parsed.name,
      emailHash: emailToHash(parsed.email),
      emailPlain: parsed.email,
      website: parsed.website,
      md: parsed.md,
      parentId: null,
      isAdmin: false,
    });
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
        });
      } catch (err) {
        console.error("message notification failed:", err);
      }
      // 邮件通知站长（尽力而为）
      const notifyEmail = (map.get("notify_email") ?? "").trim();
      if (notifyEmail) {
        const host = new URL(request.url).host;
        execCtx.waitUntil(
          (async () => {
            await sendSiteMail(
              env,
              notifyEmail,
              adminNewItemMail(
                { siteName: map.get("site_name") ?? "", siteUrl: host },
                "留言",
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
