// GET /api/admin/posts/:id?cpage=N（含已删评论）；PATCH /api/admin/posts/:id；DELETE /api/admin/posts/:id（软删）

import { getCloudflareContext } from "@opennextjs/cloudflare";
import type { NextRequest } from "next/server";

import { requireAdmin } from "@/lib/admin";
import { loadCommentPage } from "@/lib/comments";
import { executeOn, nowMs, queryAllOn, queryOneOn } from "@/lib/db";
import { anonIdOf, cpageFrom, fail, internalError, ok, paged, parseId, readJson } from "@/lib/http";
import { toBool } from "@/lib/json";
import { getPostRow, postToApi } from "@/lib/posts";
import type { PostRow } from "@/lib/types";
import { isRecord, POST_MD_MAX, normalizePostTitle, postTitleError } from "@/lib/validate";

export async function GET(
  request: NextRequest,
  ctx: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { env } = await getCloudflareContext();
  const denied = await requireAdmin(request);
  if (denied) return denied;
  try {
    const postId = parseId((await ctx.params).id);
    if (postId === null) return fail(404, "帖子不存在");
    const row = await getPostRow(env.DB, postId, true, true);
    if (!row) return fail(404, "帖子不存在");
    const cpage = cpageFrom(request.nextUrl.searchParams);
    const { comments, total } = await loadCommentPage(env.DB, postId, cpage, true, true);
    const post = await postToApi(env.DB, row, anonIdOf(request));
    return ok({ post, comments: paged(comments, cpage, total) });
  } catch (err) {
    return internalError(err);
  }
}

export async function PATCH(
  request: NextRequest,
  ctx: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { env } = await getCloudflareContext();
  const denied = await requireAdmin(request);
  if (denied) return denied;
  try {
    const postId = parseId((await ctx.params).id);
    if (postId === null) return fail(404, "帖子不存在");
    const row = await queryOneOn<PostRow>(env.DB, "SELECT * FROM posts WHERE id = ?", [postId]);
    if (!row) return fail(404, "帖子不存在");

    const body = await readJson(request);
    if (!isRecord(body)) return fail(400, "请求体格式错误");

    let md = row.md;
    if (body.md !== undefined) {
      if (typeof body.md !== "string") return fail(400, "正文格式不正确");
      if (body.md.length > POST_MD_MAX) return fail(400, `正文不能超过 ${POST_MD_MAX} 字`);
      md = body.md;
    }
    let pinned = toBool(row.pinned);
    if (body.pinned !== undefined) {
      if (typeof body.pinned !== "boolean") return fail(400, "置顶参数不正确");
      pinned = body.pinned;
    }
    let title: string | null = row.title ?? null;
    if (body.title !== undefined) {
      const titleErr = postTitleError(body.title);
      if (titleErr) return fail(400, titleErr);
      title = normalizePostTitle(body.title);
    }

    // imageKeys：全量有序数组。不在数组里的 key → 删 R2 对象 + 删行；数组顺序 → 重建 position。
    if (body.imageKeys !== undefined) {
      if (
        !Array.isArray(body.imageKeys) ||
        !body.imageKeys.every((key) => typeof key === "string")
      ) {
        return fail(400, "图片参数不正确");
      }
      const keys = body.imageKeys as string[];
      if (new Set(keys).size !== keys.length) return fail(400, "图片参数不正确");
      const existing = await queryAllOn<{ key: string }>(env.DB, "SELECT key FROM post_images WHERE post_id = ?", [postId]);
      const existingKeys = new Set(existing.map((e) => e.key));
      for (const key of keys) {
        if (!existingKeys.has(key)) return fail(400, "图片不存在");
      }
      const requested = new Set(keys);
      const removed = existing.filter((e) => !requested.has(e.key));
      for (const e of removed) {
        await env.R2.delete(e.key);
        await executeOn(env.DB, "DELETE FROM post_images WHERE post_id = ? AND key = ?", [postId, e.key]);
      }
      for (let i = 0; i < keys.length; i += 1) {
        await executeOn(env.DB, "UPDATE post_images SET position = ? WHERE post_id = ? AND key = ?", [i, postId, keys[i]]);
      }
    }

    await executeOn(env.DB, "UPDATE posts SET title = ?, md = ?, pinned = ?, updated_at = ? WHERE id = ?", [
      title,
      md,
      pinned ? 1 : 0,
      nowMs(),
      postId,
    ]);
    const updated = await getPostRow(env.DB, postId, true, true);
    if (!updated) throw new Error("post update failed");
    return ok(await postToApi(env.DB, updated, anonIdOf(request)));
  } catch (err) {
    return internalError(err);
  }
}

export async function DELETE(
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
    // 幂等：已软删则不更新时间戳（避免误点两次重置 7 天清除窗口）
    await executeOn(env.DB, "UPDATE posts SET deleted_at = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL", [nowMs(), nowMs(), postId]);
    return ok({ ok: true });
  } catch (err) {
    return internalError(err);
  }
}
