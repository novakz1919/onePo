// POST /api/public/posts/:id/comments
// body { name, email, website?, md, token, parentId? }（parentId 选填：回复一级评论）
// Turnstile：缺 token 且无免验 Cookie → 403 code=turnstile_required（前端弹窗补验）
// 防护：非站长（或跨站）请求按 IP 限流 6 次/10 分钟；60 秒内同人同帖不重复通知与发信。

import { getCloudflareContext } from "@opennextjs/cloudflare";
import type { NextRequest } from "next/server";

import { isAdminRequest, isCrossSiteRequest } from "@/lib/admin";
import { insertComment } from "@/lib/comments";
import { queryOneOn } from "@/lib/db";
import { emailToHash } from "@/lib/gravatar";
import { fail, failWithCode, internalError, ok, parseId, readJson } from "@/lib/http";
import { commentToJson } from "@/lib/json";
import { adminNewItemMail, sendSiteMail, visitorReplyMail } from "@/lib/mailer";
import { addNotification, commentSnippet, hasRecentNotification } from "@/lib/notify";
import { checkRateLimit } from "@/lib/rate";
import { readSettingsMap } from "@/lib/settings";
import { TurnstileError, verifyTurnstile } from "@/lib/turnstile";
import { visitorKeyOf } from "@/lib/moderation";
import { isRecord, parseVisitorFields } from "@/lib/validate";

/** 通知/站长邮件去重窗口：同人同帖 60 秒内只通知一次 */
const NOTIFY_DEDUPE_MS = 60_000;

export async function POST(
  request: NextRequest,
  ctx: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { env, ctx: execCtx } = await getCloudflareContext();
  try {
    const postId = parseId((await ctx.params).id);
    if (postId === null) return fail(404, "帖子不存在");

    const body = await readJson(request);
    const parsed = parseVisitorFields(body);
    if (typeof parsed === "string") return fail(400, parsed);

    const post = await queryOneOn<{ id: number }>(env.DB, "SELECT id FROM posts WHERE id = ? AND deleted_at IS NULL", [
      postId,
    ]);
    if (!post) return fail(404, "帖子不存在");

    // 站长且请求同源 → 跳过限流；跨站请求必须计入（Access Cookie 为 SameSite=None，
    // 跨站请求同样带 Cf-Access-Jwt-Assertion，必须补同源判定）
    const admin = (await isAdminRequest(request)) && !isCrossSiteRequest(request);
    if (!admin) {
      const rl = await checkRateLimit(env, "comment", request);
      if (!rl.allowed) return fail(429, "操作过于频繁，请稍后再试", { "Retry-After": String(rl.retryAfterSec) });
    }

    // 回复对象：本贴内任意未删除评论（可回复回复）；回复挂到其所属顶级评论下
    let parentId: number | null = null;
    let replyToId: number | null = null;
    let replyTarget: { emailPlain: string | null; name: string } | null = null;
    if (isRecord(body)) {
      const rawParent = body.parentId;
      if (rawParent !== undefined && rawParent !== null) {
        if (typeof rawParent !== "number" || !Number.isInteger(rawParent) || rawParent <= 0) {
          return fail(400, "回复对象无效");
        }
        const target = await queryOneOn<{ id: number; parent_id: number | null; email_plain: string | null; name: string }>(
          env.DB,
          "SELECT id, parent_id, email_plain, name FROM comments WHERE id = ? AND post_id = ? AND deleted_at IS NULL",
          [rawParent, postId],
        );
        if (!target) return fail(400, "回复对象无效");
        replyToId = target.id;
        parentId = target.parent_id ?? target.id;
        replyTarget = { emailPlain: target.email_plain, name: target.name };
      }
    }

    const token = isRecord(body) && typeof body.token === "string" ? body.token : null;
    let setCookie: string | undefined;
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

    const row = await insertComment(env.DB, {
      postId,
      parentId,
      replyToId,
      name: parsed.name,
      emailHash: emailToHash(parsed.email),
      emailPlain: parsed.email,
      visitorKey: visitorKeyOf(parsed.email, parsed.fingerprint),
      website: parsed.website,
      md: parsed.md,
      isAdmin: false,
    });
    const map = await readSettingsMap(env.DB);
    // 自动通过（白名单）的回复：立即邮件通知被回复者；待审核的回复在站长审核通过时通知（见 approve 路由）
    if (replyToId !== null && row.approved === 1 && replyTarget?.emailPlain) {
      const host = new URL(request.url).host;
      execCtx.waitUntil(
        (async () => {
          await sendSiteMail(
            env,
            replyTarget.emailPlain as string,
            visitorReplyMail(
              { siteName: map.get("site_name") ?? "", siteUrl: host },
              "评论",
              replyTarget.name,
              parsed.md,
              `https://${host}/post/${postId}`,
            ),
            map.get("site_name") ?? "博客",
          );
        })(),
      );
    }
    // 通知与站长邮件合并门控：60 秒内同人同帖只通知/发信一次（防连点与快速重试）
    const recent = await hasRecentNotification(
      env,
      { type: parentId === null ? "comment" : "reply", postId, actorName: parsed.name },
      NOTIFY_DEDUPE_MS,
    );
    if (!recent) {
      // 通知写入尽力而为：评论已落库，通知失败不返回 500（避免客户端重试产生重复评论）
      try {
        await addNotification(env, {
          type: parentId === null ? "comment" : "reply",
          postId,
          actorName: parsed.name,
          snippet: commentSnippet(parsed.md),
          visitorKey: visitorKeyOf(parsed.email, parsed.fingerprint),
        });
      } catch (err) {
        console.error("comment notification failed:", err);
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
                parentId === null ? "评论" : "回复",
                parsed.name,
                parsed.md,
                `https://${host}/post/${postId}`,
                row.approved === 0,
              ),
              map.get("site_name") ?? "博客",
            );
          })(),
        );
      }
    }
    return ok(commentToJson(row, []), 201, setCookie ? { "Set-Cookie": setCookie } : undefined);
  } catch (err) {
    return internalError(err);
  }
}
