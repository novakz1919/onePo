// POST /api/admin/site/logo（multipart 字段 logo，仅 PNG）→ { logoUrl }
// DELETE /api/admin/site/logo → { logoUrl: null }
// 上传同时生成 site/favicon.ico（PNG 包进 ICO 容器），logo_version + 1 破缓存。

import { getCloudflareContext } from "@opennextjs/cloudflare";
import type { NextRequest } from "next/server";

import { requireAdmin } from "@/lib/admin";
import { fail, internalError, ok } from "@/lib/http";
import { pngToIco } from "@/lib/ico";
import { MAX_IMAGE_BYTES, magicOk } from "@/lib/images";
import { bumpLogoVersion } from "@/lib/settings";

export async function POST(request: NextRequest): Promise<Response> {
  const { env } = await getCloudflareContext();
  const denied = await requireAdmin(request);
  if (denied) return denied;
  try {
    const form = await request.formData();
    const entry = form.get("logo");
    if (!(entry instanceof File) || entry.size === 0) return fail(400, "请上传 PNG 图片");
    if (entry.size > MAX_IMAGE_BYTES) return fail(400, "单张图片不能超过 10MB");
    // 魔数校验：只接受真正的 PNG（content-type 可伪造，且后续要包进 ICO 容器）
    const head = new Uint8Array(await entry.slice(0, 12).arrayBuffer());
    if (!magicOk("image/png", head)) return fail(400, "Logo 需为 PNG 图片");
    const bytes = new Uint8Array(await entry.arrayBuffer());
    // favicon 字段：前端生成并上传的 64×64 PNG（保证 ICO 目录尺寸与内嵌图一致）；
    // 缺省回退到 logo 本体（尺寸可能不符，浏览器会拒渲染，但至少不 500）
    const favEntry = form.get("favicon");
    const faviconBytes =
      favEntry instanceof File && favEntry.size > 0 ? new Uint8Array(await favEntry.arrayBuffer()) : bytes;
    let ico: Uint8Array;
    try {
      ico = pngToIco(faviconBytes);
    } catch {
      return fail(400, "仅支持 PNG 图片");
    }
    // 先递增版本再写图：后续任一步失败都不会出现「新图已生效但版本未递增」的缓存错位
    const version = await bumpLogoVersion(env);
    const prev = await env.R2.get("site/logo");
    await env.R2.put("site/logo", bytes, { httpMetadata: { contentType: "image/png" } });
    try {
      await env.R2.put("site/favicon.ico", ico, { httpMetadata: { contentType: "image/x-icon" } });
    } catch (err) {
      // 第二步失败：恢复旧 logo（原本无 logo 则删除），避免新旧不一致
      try {
        if (prev) {
          await env.R2.put("site/logo", prev.body, { httpMetadata: prev.httpMetadata });
        } else {
          await env.R2.delete("site/logo");
        }
      } catch {
        /* 补偿尽力而为 */
      }
      throw err;
    }
    return ok({ logoUrl: `/static/logo?v=${version}` });
  } catch (err) {
    return internalError(err);
  }
}

export async function DELETE(request: NextRequest): Promise<Response> {
  const { env } = await getCloudflareContext();
  const denied = await requireAdmin(request);
  if (denied) return denied;
  try {
    await env.R2.delete("site/logo");
    await env.R2.delete("site/favicon.ico");
    await bumpLogoVersion(env);
    return ok({ logoUrl: null });
  } catch (err) {
    return internalError(err);
  }
}
