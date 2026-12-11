// DELETE /api/admin/messages/:id → 软删 → { ok: true }

import { getCloudflareContext } from "@opennextjs/cloudflare";
import type { NextRequest } from "next/server";

import { requireAdmin } from "@/lib/admin";
import { executeOn, nowMs, queryOneOn } from "@/lib/db";
import { fail, internalError, ok, parseId } from "@/lib/http";

export async function DELETE(
  request: NextRequest,
  ctx: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { env } = await getCloudflareContext();
  const denied = await requireAdmin(request);
  if (denied) return denied;
  try {
    const messageId = parseId((await ctx.params).id);
    if (messageId === null) return fail(404, "留言不存在");
    const exists = await queryOneOn<{ id: number }>(env.DB, "SELECT id FROM messages WHERE id = ?", [messageId]);
    if (!exists) return fail(404, "留言不存在");
    // 幂等：已软删则不更新时间戳（避免误点两次重置 7 天清除窗口）
    await executeOn(env.DB, "UPDATE messages SET deleted_at = ? WHERE id = ? AND deleted_at IS NULL", [nowMs(), messageId]);
    return ok({ ok: true });
  } catch (err) {
    return internalError(err);
  }
}
