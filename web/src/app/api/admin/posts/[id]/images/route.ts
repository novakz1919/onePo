// POST /api/admin/posts/:id/images（multipart 字段 images，若干张，追加到末尾）
// → { images: [{ key, url }] }
// DELETE /api/admin/posts/:id/images?key=<key> → 移除单张（R2 + 关联行）

import { getCloudflareContext } from "@opennextjs/cloudflare";
import type { NextRequest } from "next/server";

import { requireAdmin } from "@/lib/admin";
import { executeOn, queryOneOn } from "@/lib/db";
import { fail, internalError, ok, parseId } from "@/lib/http";
import { collectImages, nextImagePosition, storePostImages } from "@/lib/images";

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
    const post = await queryOneOn<{ id: number }>(env.DB, "SELECT id FROM posts WHERE id = ?", [postId]);
    if (!post) return fail(404, "帖子不存在");

    const form = await request.formData();
    const images = await collectImages(form, { min: 1 });
    if (typeof images === "string") return fail(400, images);
    const start = await nextImagePosition(env.DB, postId);
    const stored = await storePostImages(env, postId, images, start);
    return ok({ images: stored }, 201);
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
    const key = request.nextUrl.searchParams.get("key") ?? "";
    // 只允许删除本帖名下、无路径穿越的 key
    if (!key || key.includes("..") || !key.startsWith(`posts/${postId}/`)) {
      return fail(400, "图片参数无效");
    }
    await env.R2.delete(key);
    await executeOn(env.DB, "DELETE FROM post_images WHERE post_id = ? AND key = ?", [postId, key]);
    return ok({});
  } catch (err) {
    return internalError(err);
  }
}
