// GET /api/admin/messages?page=N → 分页列表（含未审核与软删；停用时不 404，站长始终可看可恢复）
// POST /api/admin/messages → 站长回复（body { md, parentId }），自动审核通过并邮件通知被回复游客
// parentId 可指向任意未删除留言（顶级或回复）；回复挂到其所属顶级留言下，reply_to_id 记录实际回复目标。

import { getCloudflareContext } from "@opennextjs/cloudflare";
import type { NextRequest } from "next/server";

import { requireAdmin } from "@/lib/admin";
import { insertMessage, listMessagesPage, messagesToApi, resolveMessageReplyTarget } from "@/lib/messages";
import { emailOfRow } from "@/lib/email-store";
import { emailToHash } from "@/lib/gravatar";
import { fail, internalError, ok, pageFrom, paged, readJson } from "@/lib/http";
import { messageToJson } from "@/lib/json";
import { visitorReplyMail, sendSiteMail } from "@/lib/mailer";
import { readSettingsMap } from "@/lib/settings";
import { isRecord, parseAdminCommentMd } from "@/lib/validate";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest): Promise<Response> {
  const { env } = await getCloudflareContext();
  const denied = await requireAdmin(request);
  if (denied) return denied;
  try {
    const page = pageFrom(request.nextUrl.searchParams);
    const { rows, replies, total } = await listMessagesPage(env.DB, page, true, true);
    return ok(paged(messagesToApi(rows, replies), page, total));
  } catch (err) {
    return internalError(err);
  }
}

export async function POST(request: NextRequest): Promise<Response> {
  const { env, ctx } = await getCloudflareContext();
  const denied = await requireAdmin(request);
  if (denied) return denied;
  try {
    const body = await readJson(request);
    const parsed = parseAdminCommentMd(body);
    if (typeof parsed === "string") return fail(400, parsed);

    // 回复对象：任意未删除留言（顶级或回复）；回复挂到其所属顶级留言下
    let parentId: number | null = null;
    let replyToId: number | null = null;
    let replyTargetEmail: string | null = null;
    if (isRecord(body) && body.parentId !== undefined && body.parentId !== null) {
      const raw = body.parentId;
      if (typeof raw !== "number" || !Number.isInteger(raw) || raw <= 0) return fail(400, "回复对象无效");
      const resolved = await resolveMessageReplyTarget(env.DB, raw, false);
      if (!resolved) return fail(400, "回复对象无效");
      replyToId = resolved.target.id;
      parentId = resolved.topParentId;
      // 邮箱只在服务端解密（SEC-006），仅用于发信
      replyTargetEmail = await emailOfRow(env, resolved.target);
    }

    const map = await readSettingsMap(env.DB);
    const ownerName = (map.get("owner_name") ?? "站长").trim() || "站长";
    const row = await insertMessage(env.DB, {
      name: ownerName,
      emailHash: emailToHash(""),
      // 站长内容没有邮箱：两列都留空
      emailEnc: null,
      emailPlain: null,
      // 站长内容恒自动通过（insertMessage 内 isAdmin=true 优先），邮箱验证与本路径无关
      emailVerified: false,
      website: null,
      md: parsed.md,
      parentId,
      replyToId,
      isAdmin: true,
    });

    // 站长回复 → 邮件通知被回复的游客（尽力而为，绝不阻塞）
    if (replyTargetEmail) {
      const host = new URL(request.url).host;
      ctx.waitUntil(
        (async () => {
          await sendSiteMail(
            env,
            replyTargetEmail,
            visitorReplyMail(
              { siteName: map.get("site_name") ?? "", siteUrl: host },
              "留言",
              ownerName,
              parsed.md,
              `https://${host}/guestbook`,
            ),
            map.get("site_name") ?? "博客",
          );
        })(),
      );
    }

    return ok(messageToJson(row), 201);
  } catch (err) {
    return internalError(err);
  }
}
