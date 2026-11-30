// POST /api/admin/images（multipart 字段 images，单次一个文件；图片 ≤10MB / 视频 ≤50MB）
// → { images: [{ url, kind: "image" | "video" }] }
// DELETE /api/admin/images?key=<key> → 删除单个（R2 对象；仅限 content/ 前缀）
// 通用内容媒体（关于页 Markdown 插图、正文内嵌视频等）：R2 key = content/<uuid>.<ext>，无数据库行。
// 与 /img/* 同源出图（custom-worker 直出），URL 永久缓存。

import { getCloudflareContext } from "@opennextjs/cloudflare";
import type { NextRequest } from "next/server";

import { requireAdmin } from "@/lib/admin";
import { collectMedia } from "@/lib/images";
import { fail, internalError, ok } from "@/lib/http";

export async function POST(request: NextRequest): Promise<Response> {
  const { env } = await getCloudflareContext();
  const denied = await requireAdmin(request);
  if (denied) return denied;
  try {
    const form = await request.formData();
    const media = await collectMedia(form);
    if (typeof media === "string") return fail(400, media);
    const uploaded: { url: string; kind: "image" | "video" }[] = [];
    const uploadedKeys: string[] = [];
    try {
      for (const item of media) {
        const key = `content/${crypto.randomUUID()}.${item.ext}`;
        const bytes = new Uint8Array(await item.file.arrayBuffer());
        await env.R2.put(key, bytes, { httpMetadata: { contentType: item.file.type } });
        uploadedKeys.push(key);
        uploaded.push({ url: `/img/${key}`, kind: item.kind });
      }
    } catch (err) {
      // 批量上传中途失败：回删本次已写对象（content/* 无数据库行，不留孤儿）
      for (const key of uploadedKeys) {
        try {
          await env.R2.delete(key);
        } catch {
          /* 补偿尽力而为 */
        }
      }
      throw err;
    }
    return ok({ images: uploaded }, 201);
  } catch (err) {
    return internalError(err);
  }
}

export async function DELETE(request: NextRequest): Promise<Response> {
  const { env } = await getCloudflareContext();
  const denied = await requireAdmin(request);
  if (denied) return denied;
  try {
    const key = request.nextUrl.searchParams.get("key") ?? "";
    // 只允许删除 content/ 名下、无路径穿越的 key
    if (!key || key.includes("..") || !key.startsWith("content/")) {
      return fail(400, "图片参数无效");
    }
    await env.R2.delete(key);
    return ok({});
  } catch (err) {
    return internalError(err);
  }
}
