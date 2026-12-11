// DELETE /api/admin/messages/:id/purge → 立即彻底删除（跳过 7 天软删窗口）→ { ok: true }
// 与 Cron 期满清理同一实现（lib/purge.ts）：其下回复一并删除，不留不可见孤儿。

import { getCloudflareContext } from "@opennextjs/cloudflare";
import type { NextRequest } from "next/server";

import { requireAdmin } from "@/lib/admin";
import { queryOneOn } from "@/lib/db";
import { fail, internalError, ok, parseId } from "@/lib/http";
import { purgeMessage } from "@/lib/purge";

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
    const row = await queryOneOn<{ deleted_at: number | null }>(
      env.DB,
      "SELECT deleted_at FROM messages WHERE id = ?",
      [messageId],
    );
    if (!row) return fail(404, "留言不存在");
    // 只允许对「软删中」的内容立即清除：未软删内容必须先走软删，避免一次误点就从线上抹掉
    if (row.deleted_at === null) return fail(400, "请先删除再立即清除");
    await purgeMessage(env, messageId);
    return ok({ ok: true });
  } catch (err) {
    return internalError(err);
  }
}
