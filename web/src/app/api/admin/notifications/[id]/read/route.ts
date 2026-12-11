// POST /api/admin/notifications/:id/read → { ok: true }（单条 unread=0）

import { getCloudflareContext } from "@opennextjs/cloudflare";
import type { NextRequest } from "next/server";

import { requireAdmin } from "@/lib/admin";
import { executeOn } from "@/lib/db";
import { fail, internalError, ok, parseId } from "@/lib/http";

export async function POST(
  request: NextRequest,
  ctx: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { env } = await getCloudflareContext();
  const denied = await requireAdmin(request);
  if (denied) return denied;
  try {
    const notificationId = parseId((await ctx.params).id);
    if (notificationId === null) return fail(404, "通知不存在");
    await executeOn(env.DB, "UPDATE notifications SET unread = 0 WHERE id = ?", [notificationId]);
    return ok({ ok: true });
  } catch (err) {
    return internalError(err);
  }
}
