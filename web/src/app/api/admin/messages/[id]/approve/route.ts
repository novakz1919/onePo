// POST /api/admin/messages/:id/approve → 审核通过；批量通过该游客名下所有待审核评论/留言；
// 邮件通知留言者（一次）+ 被回复者（每条回复一次，按目标邮箱去重；评论与留言回复均覆盖）。

import { getCloudflareContext } from "@opennextjs/cloudflare";
import type { NextRequest } from "next/server";

import { requireAdmin } from "@/lib/admin";
import { executeOn } from "@/lib/db";
import { fail, internalError, ok, parseId } from "@/lib/http";
import { sendSiteMail, visitorApprovedMail } from "@/lib/mailer";
import { approveGuestPending, notifyApprovedReplyTargets, visitorKeyOf } from "@/lib/moderation";
import { getMessageRow } from "@/lib/messages";
import { readSettingsMap } from "@/lib/settings";

export async function POST(
  request: NextRequest,
  ctx: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { env, ctx: execCtx } = await getCloudflareContext();
  const denied = await requireAdmin(request);
  if (denied) return denied;
  try {
    const messageId = parseId((await ctx.params).id);
    if (messageId === null) return fail(404, "留言不存在");
    const row = await getMessageRow(env.DB, messageId);
    if (!row) return fail(404, "留言不存在");
    await executeOn(env.DB, "UPDATE messages SET approved = 1 WHERE id = ?", [messageId]);

    const map = await readSettingsMap(env.DB);
    const host = new URL(request.url).host;
    const siteName = map.get("site_name") ?? "博客";
    if (row.email_plain) {
      // 批量通过该游客名下所有待审核评论/留言（含回复；按邮箱归组）
      const pendingReplies = await approveGuestPending(env.DB, visitorKeyOf(row.email_plain, null));
      // 邮件通知留言者本人（一次）
      execCtx.waitUntil(
        (async () => {
          await sendSiteMail(
            env,
            row.email_plain as string,
            visitorApprovedMail({ siteName, siteUrl: host }, "留言", `https://${host}/guestbook`),
            siteName,
          );
        })(),
      );
      // 批量通过的待审回复：通知各自被回复者
      await notifyApprovedReplyTargets(env, execCtx, pendingReplies, host, siteName);
    } else if (row.visitor_key) {
      // 未留邮箱的游客：按指纹归组批量通过（其待审回复同样通知被回复者）
      const pendingReplies = await approveGuestPending(env.DB, row.visitor_key);
      await notifyApprovedReplyTargets(env, execCtx, pendingReplies, host, siteName);
    }
    return ok({ ok: true });
  } catch (err) {
    return internalError(err);
  }
}
