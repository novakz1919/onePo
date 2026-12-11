// POST /api/admin/posts/:id/restore → { ok: true }

import { getCloudflareContext } from "@opennextjs/cloudflare";
import type { NextRequest } from "next/server";

import { requireAdmin } from "@/lib/admin";
import { executeOn, nowMs, queryOneOn } from "@/lib/db";
import { fail, internalError, ok, parseId } from "@/lib/http";

export async function POST(
  request: NextRequest,
  ctx: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { env } = await getCloudflareContext();
  const denied = await requireAdmin(request);
  if (denied) return denied;
  try {
    const postId = parseId((await ctx.params).id);
    if (postId === null) return fail(404, "帖子不存在");
    const exists = await queryOneOn<{ id: number }>(env.DB, "SELECT id FROM posts WHERE id = ?", [postId]);
    if (!exists) return fail(404, "帖子不存在");
    await executeOn(env.DB, "UPDATE posts SET deleted_at = NULL, updated_at = ? WHERE id = ?", [nowMs(), postId]);
    return ok({ ok: true });
  } catch (err) {
    return internalError(err);
  }
}
