// GET /avatar/<不透明 id> → 本站反代 Gravatar 头像（SEC-003 整改）。
//
// 隐私：公开接口与页面只出现随机 avatar_id（16 字节 hex，与邮箱/行号无关联）；邮箱 md5 只在服务端
// 由 id 反查得到，且上游请求由 Worker 发出——访客 IP 不再暴露给 gravatar.com，也无法从 URL 反查邮箱。
// 缓存：R2 里按邮箱哈希存一份（同一个人多条评论共享同一份图，30 天软过期后重建）；
// 浏览器侧 Cache-Control 1 天。查不到人/上游失败/体积异常 → 回退本站默认 SVG 头像。

import { getCloudflareContext } from "@opennextjs/cloudflare";
import type { NextRequest } from "next/server";

import { queryOneOn } from "@/lib/db";
import { DEFAULT_AVATAR_SVG } from "@/lib/default-avatar";
import { gravatarUpstreamUrl, isAvatarId } from "@/lib/gravatar";

export const dynamic = "force-dynamic";

/** R2 缓存前缀：桶内路径，不经 /img/（/img/ 只放行 posts/、content/） */
const CACHE_PREFIX = "avatar-cache/";
const CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000;
/** 上游图片体积上限（Gravatar 96px 通常 <20KB；超过即视为异常，不落缓存） */
const MAX_BYTES = 1024 * 1024;
const BROWSER_CACHE = "public, max-age=86400";

function imageHeaders(contentType: string, extra?: Record<string, string>): Record<string, string> {
  return {
    "content-type": contentType,
    "cache-control": BROWSER_CACHE,
    "x-content-type-options": "nosniff",
    ...extra,
  };
}

/** 默认 SVG 头像（未找到/上游失败）：短缓存，避免把「暂时失败」固化在浏览器里 */
function svgFallback(): Response {
  return new Response(DEFAULT_AVATAR_SVG, {
    status: 200,
    headers: imageHeaders("image/svg+xml; charset=utf-8", { "cache-control": "public, max-age=600" }),
  });
}

function cachedResponse(obj: R2ObjectBody): Response {
  return new Response(obj.body, {
    headers: imageHeaders(obj.httpMetadata?.contentType ?? "image/png", {
      "content-length": String(obj.size),
    }),
  });
}

export async function GET(_request: NextRequest, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  const id = (await ctx.params).id;
  // 形状校验先行：不合法 id 不进 SQL/R2
  if (!isAvatarId(id)) return svgFallback();
  const { env, ctx: execCtx } = await getCloudflareContext();
  try {
    // 不透明 id → 邮箱哈希（两张表共用 id 空间；唯一索引各建一份，索引查找）
    const row = await queryOneOn<{ email_hash: string }>(
      env.DB,
      "SELECT email_hash FROM comments WHERE avatar_id = ? UNION ALL SELECT email_hash FROM messages WHERE avatar_id = ? LIMIT 1",
      [id, id],
    );
    const hash = row?.email_hash?.trim() ?? "";
    if (!/^[0-9a-f]{32}$/.test(hash)) return svgFallback();

    const cacheKey = `${CACHE_PREFIX}${hash}`;
    const cached = await env.R2.get(cacheKey);
    if (cached && Date.now() - cached.uploaded.getTime() < CACHE_TTL_MS) return cachedResponse(cached);

    const upstream = await fetch(gravatarUpstreamUrl(hash));
    const contentType = upstream.headers.get("content-type") ?? "";
    if (!upstream.ok || !contentType.startsWith("image/")) {
      return cached ? cachedResponse(cached) : svgFallback();
    }
    const body = await upstream.arrayBuffer();
    if (body.byteLength === 0 || body.byteLength > MAX_BYTES) {
      return cached ? cachedResponse(cached) : svgFallback();
    }
    // 回写缓存不阻塞响应；失败只影响下次是否回源（不影响本次出图）
    execCtx.waitUntil(
      env.R2.put(cacheKey, body, { httpMetadata: { contentType } }).catch(() => undefined),
    );
    return new Response(body, { headers: imageHeaders(contentType) });
  } catch (err) {
    console.error("avatar proxy failed:", err);
    return svgFallback();
  }
}
