// GET /api/admin/posts?page=N（含已删）；POST /api/admin/posts（multipart：md + images 若干张）

import { getCloudflareContext } from "@opennextjs/cloudflare";
import type { NextRequest } from "next/server";

import { requireAdmin } from "@/lib/admin";
import { executeOn, nowMs } from "@/lib/db";
import { anonIdOf, fail, internalError, ok, pageFrom, paged } from "@/lib/http";
import { collectImages, removePostImages, storePostImages } from "@/lib/images";
import { toIso } from "@/lib/json";
import { listPostsToApi } from "@/lib/posts";
import { POST_MD_MAX, normalizePostTitle, postTitleError } from "@/lib/validate";

export async function GET(request: NextRequest): Promise<Response> {
  const { env } = await getCloudflareContext();
  const denied = await requireAdmin(request);
  if (denied) return denied;
  try {
    const page = pageFrom(request.nextUrl.searchParams);
    const { items, total } = await listPostsToApi(env.DB, page, true, true, anonIdOf(request));
    return ok(paged(items, page, total));
  } catch (err) {
    return internalError(err);
  }
}

export async function POST(request: NextRequest): Promise<Response> {
  const { env } = await getCloudflareContext();
  const denied = await requireAdmin(request);
  if (denied) return denied;
  try {
    const form = await request.formData();
    const mdEntry = form.get("md");
    let md: string;
    if (mdEntry === null) {
      md = "";
    } else if (typeof mdEntry === "string") {
      md = mdEntry;
    } else {
      return fail(400, "正文格式不正确");
    }
    if (md.length > POST_MD_MAX) return fail(400, `正文不能超过 ${POST_MD_MAX} 字`);
    const titleEntry = form.get("title");
    let title: string | null = null;
    if (titleEntry !== null) {
      const titleErr = postTitleError(titleEntry);
      if (titleErr) return fail(400, titleErr);
      title = normalizePostTitle(titleEntry);
    }
    const images = await collectImages(form, { min: 0 });
    if (typeof images === "string") return fail(400, images);
    if (md.trim().length === 0 && images.length === 0) return fail(400, "正文与图片不能同时为空");

    // 先插 posts 行拿 id，再传图（图 key 依赖 postId）；传图失败 → 补偿删除半成品帖与已传对象
    const now = nowMs();
    const res = await executeOn(
      env.DB,
      "INSERT INTO posts (title, md, pinned, deleted_at, created_at, updated_at) VALUES (?, ?, 0, NULL, ?, ?)",
      [title, md, now, now],
    );
    const postId = res.meta.last_row_id;
    let stored: { key: string; url: string }[];
    try {
      stored = await storePostImages(env, postId, images, 1);
    } catch (err) {
      try {
        await removePostImages(env, postId);
        await executeOn(env.DB, "DELETE FROM posts WHERE id = ?", [postId]);
      } catch (cleanupErr) {
        console.error("post publish compensation failed:", cleanupErr);
      }
      throw err;
    }
    return ok(
      {
        id: postId,
        title: title ?? "",
        md,
        pinned: false,
        deletedAt: null,
        createdAt: toIso(now),
        updatedAt: toIso(now),
        images: stored.map((img) => img.url),
        likes: 0,
        comments: 0,
        liked: false,
      },
      201,
    );
  } catch (err) {
    return internalError(err);
  }
}
