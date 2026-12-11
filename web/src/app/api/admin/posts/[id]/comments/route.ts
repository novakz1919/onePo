// POST /api/admin/posts/:id/comments（站长评论）
// body { md, replyToId? } → 201 Comment（isAdmin=true，name 取 settings.owner_name，自动审核通过）
// replyToId：站长点「回复」预填 @昵称 时的目标顶级评论 id——站长回复挂到该评论下（树形 #N.M），
// 并给被回复的游客发邮件通知。站长评论不产生站内通知。

import { getCloudflareContext } from "@opennextjs/cloudflare";
import type { NextRequest } from "next/server";

import { requireAdmin } from "@/lib/admin";
import { getCommentRow, insertComment } from "@/lib/comments";
import { queryOneOn } from "@/lib/db";
import { emailOfRow } from "@/lib/email-store";
import { emailToHash } from "@/lib/gravatar";
import { fail, internalError, ok, parseId, readJson } from "@/lib/http";
import { commentToJson } from "@/lib/json";
import { sendSiteMail, visitorReplyMail } from "@/lib/mailer";
import { readSettingsMap } from "@/lib/settings";
import { isRecord, parseAdminCommentMd } from "@/lib/validate";

export async function POST(
  request: NextRequest,
  ctx: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { env, ctx: execCtx } = await getCloudflareContext();
  const denied = await requireAdmin(request);
  if (denied) return denied;
  try {
    const postId = parseId((await ctx.params).id);
    if (postId === null) return fail(404, "帖子不存在");
    const post = await queryOneOn<{ id: number }>(env.DB, "SELECT id FROM posts WHERE id = ?", [postId]);
    if (!post) return fail(404, "帖子不存在");
    const body = await readJson(request);
    const parsed = parseAdminCommentMd(body);
    if (typeof parsed === "string") return fail(400, parsed);

    // 回复目标：必须存在、属于本帖、未删除（可回复回复）；回复挂到其所属顶级评论下
    let parentId: number | null = null;
    let replyToId: number | null = null;
    let targetEmail: string | null = null;
    if (isRecord(body) && typeof body.replyToId === "number" && Number.isInteger(body.replyToId) && body.replyToId > 0) {
      const target = await getCommentRow(env.DB, body.replyToId);
      if (!target || target.post_id !== postId || target.deleted_at !== null) {
        return fail(400, "回复对象无效");
      }
      parentId = target.parent_id ?? target.id;
      replyToId = target.id;
      // 邮箱只在服务端解密（SEC-006），仅用于发信
      targetEmail = await emailOfRow(env, target);
    }

    const map = await readSettingsMap(env.DB);
    const ownerName = (map.get("owner_name") ?? "站长").trim() || "站长";
    const row = await insertComment(env.DB, {
      postId,
      parentId,
      replyToId,
      name: ownerName,
      emailHash: emailToHash(""),
      // 站长内容没有邮箱：两列都留空
      emailEnc: null,
      emailPlain: null,
      // 站长内容恒自动通过（insertComment 内 isAdmin=true 优先），邮箱验证与本路径无关
      emailVerified: false,
      website: null,
      md: parsed.md,
      isAdmin: true,
    });

    // 站长回复游客 → 邮件通知对方（尽力而为）
    if (targetEmail) {
      const host = new URL(request.url).host;
      execCtx.waitUntil(
        (async () => {
          await sendSiteMail(
            env,
            targetEmail,
            visitorReplyMail(
              { siteName: map.get("site_name") ?? "", siteUrl: host },
              "评论",
              ownerName,
              parsed.md,
              `https://${host}/post/${postId}`,
            ),
            map.get("site_name") ?? "博客",
          );
        })(),
      );
    }

    return ok(commentToJson(row, []), 201);
  } catch (err) {
    return internalError(err);
  }
}
