// POST /api/admin/messages/:id/approve → 审核通过；邮件通知留言者（留了邮箱才发，尽力而为）

import { getCloudflareContext } from "@opennextjs/cloudflare";
import type { NextRequest } from "next/server";

import { requireAdmin } from "@/lib/admin";
import { executeOn } from "@/lib/db";
import { fail, internalError, ok, parseId } from "@/lib/http";
import { sendSiteMail, visitorApprovedMail } from "@/lib/mailer";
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
              "留言",
              `https://${host}/guestbook`,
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
