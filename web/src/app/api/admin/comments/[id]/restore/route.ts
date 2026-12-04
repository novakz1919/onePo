// POST /api/admin/comments/:id/restore → { ok: true }

import { getCloudflareContext } from "@opennextjs/cloudflare";
import type { NextRequest } from "next/server";

import { requireAdmin } from "@/lib/admin";
import { executeOn, queryOneOn } from "@/lib/db";
import { fail, internalError, ok, parseId } from "@/lib/http";

export async function POST(
  request: NextRequest,
  ctx: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { env } = await getCloudflareContext();
  const denied = await requireAdmin(request);
  if (denied) return denied;
  try {
    const commentId = parseId((await ctx.params).id);
    if (commentId === null) return fail(404, "评论不存在");
    const exists = await queryOneOn<{ id: number }>(env.DB, "SELECT id FROM comments WHERE id = ?", [commentId]);
    if (!exists) return fail(404, "评论不存在");
    await executeOn(env.DB, "UPDATE comments SET deleted_at = NULL WHERE id = ?", [commentId]);
    return ok({ ok: true });
  } catch (err) {
    return internalError(err);
  }
}
