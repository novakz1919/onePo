// POST /api/admin/comments/:id/approve → 审核通过；邮件通知评论者（留了邮箱才发，尽力而为）

import { getCloudflareContext } from "@opennextjs/cloudflare";
import type { NextRequest } from "next/server";

import { requireAdmin } from "@/lib/admin";
import { getCommentRow } from "@/lib/comments";
import { executeOn } from "@/lib/db";
import { fail, internalError, ok, parseId } from "@/lib/http";
import { sendSiteMail, visitorApprovedMail } from "@/lib/mailer";
import { readSettingsMap } from "@/lib/settings";

export async function POST(
  request: NextRequest,
  ctx: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { env, ctx: execCtx } = await getCloudflareContext();
  const denied = await requireAdmin(request);
  if (denied) return denied;
  try {
    const commentId = parseId((await ctx.params).id);
    if (commentId === null) return fail(404, "评论不存在");
    const row = await getCommentRow(env.DB, commentId);
    if (!row) return fail(404, "评论不存在");
    await executeOn(env.DB, "UPDATE comments SET approved = 1 WHERE id = ?", [commentId]);

    if (row.email_plain) {
      const map = await readSettingsMap(env.DB);
      const host = new URL(request.url).host;
      execCtx.waitUntil(
        (async () => {
          await sendSiteMail(
            env,
            row.email_plain as string,
            visitorApprovedMail(
              { siteName: map.get("site_name") ?? "", siteUrl: host },
              "评论",
              `https://${host}/post/${row.post_id}`,
            ),
            map.get("site_name") ?? "博客",
          );
        })(),
      );
    }
    return ok({ ok: true });
  } catch (err) {
    return internalError(err);
  }
}
