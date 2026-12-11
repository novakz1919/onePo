// GET /api/public/posts/:id?cpage=N → { post, comments }

import { getCloudflareContext } from "@opennextjs/cloudflare";
import type { NextRequest } from "next/server";

import { loadCommentPage } from "@/lib/comments";
import { anonIdOf, cpageFrom, fail, internalError, ok, paged, parseId } from "@/lib/http";
import { getPostRow, postToApi } from "@/lib/posts";

export async function GET(
  request: NextRequest,
  ctx: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { env } = await getCloudflareContext();
  try {
    const postId = parseId((await ctx.params).id);
    if (postId === null) return fail(404, "帖子不存在");
    const row = await getPostRow(env.DB, postId, false, false);
    if (!row) return fail(404, "帖子不存在");
    const cpage = cpageFrom(request.nextUrl.searchParams);
    const { comments, total } = await loadCommentPage(env.DB, postId, cpage, false, false);
    const post = await postToApi(env.DB, row, anonIdOf(request));
    return ok({ post, comments: paged(comments, cpage, total) });
  } catch (err) {
    return internalError(err);
  }
}
