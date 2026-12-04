// GET /sitemap.xml：站点地图（sitemaps.org 0.9 协议）。
// 条目 = 首页 + 按 settings 开关启用的静态页（guestbook_on / links_on / about_on）
//        + 最近 1000 条未软删帖子 /post/{id}（lastmod = updated_at 转 ISO）。
// 绝对 URL 需要 host：取请求 Host（与 rss.xml 同口径，Workers 下 request.url 即站点域名）。

import { getCloudflareContext } from "@opennextjs/cloudflare";
import type { NextRequest } from "next/server";

import { queryAllOn } from "@/lib/db";
import { internalError } from "@/lib/http";
import { toBool } from "@/lib/json";
import { readSettingsMap } from "@/lib/settings";

/* 开关与帖子列表随数据实时变化，不做构建期静态生成 */
export const dynamic = "force-dynamic";

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function urlEntry(base: string, path: string, lastmod?: string): string {
  return (
    "<url>" +
    `<loc>${escapeXml(`${base}${path}`)}</loc>` +
    (lastmod ? `<lastmod>${escapeXml(lastmod)}</lastmod>` : "") +
    "</url>"
  );
}

export async function GET(request: NextRequest): Promise<Response> {
  const { env } = await getCloudflareContext();
  try {
    const base = `https://${new URL(request.url).host}`;
    const map = await readSettingsMap(env.DB);
    const rows = await queryAllOn<{ id: number; updated_at: number }>(
      env.DB,
      "SELECT id, updated_at FROM posts WHERE deleted_at IS NULL ORDER BY id DESC LIMIT 1000",
      [],
    );

    const entries = [urlEntry(base, "/")];
    if (toBool(map.get("guestbook_on"))) entries.push(urlEntry(base, "/guestbook"));
    if (toBool(map.get("links_on"))) entries.push(urlEntry(base, "/links"));
    if (toBool(map.get("about_on"))) entries.push(urlEntry(base, "/about"));
    for (const row of rows) {
      const lastmod = Number.isFinite(row.updated_at) ? new Date(row.updated_at).toISOString() : undefined;
      entries.push(urlEntry(base, `/post/${row.id}`, lastmod));
    }

    const xml =
      `<?xml version="1.0" encoding="UTF-8"?>\n` +
      '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' +
      entries.join("") +
      "</urlset>";

    return new Response(xml, {
      headers: {
        "Content-Type": "application/xml; charset=utf-8",
        "Cache-Control": "public, max-age=600",
      },
    });
  } catch (err) {
    return internalError(err);
  }
}
