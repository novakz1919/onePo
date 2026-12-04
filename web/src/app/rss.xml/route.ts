// GET /rss.xml：最近 20 条已发布未删除帖子。
// channel title = settings.site_name（空则 "@"）；item：title = 帖子标题（无标题则纯文本前 60 字，
// 空则 "图片"）、description = 完整句摘要（≤120 字，无标题时取正文）、link = https://<host>/post/<id>、
// guid = post id、pubDate = RFC 822。

import { getCloudflareContext } from "@opennextjs/cloudflare";
import type { NextRequest } from "next/server";

import { queryAllOn } from "@/lib/db";
import { excerptOf, plainTextOf } from "@/lib/excerpt";
import { internalError } from "@/lib/http";
import { readSettingsMap } from "@/lib/settings";

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

export async function GET(request: NextRequest): Promise<Response> {
  const { env } = await getCloudflareContext();
  try {
    const rows = await queryAllOn<{ id: number; title: string | null; md: string; created_at: number }>(
      env.DB,
      "SELECT id, title, md, created_at FROM posts WHERE deleted_at IS NULL ORDER BY created_at DESC LIMIT 20",
      [],
    );
    const map = await readSettingsMap(env.DB);
    const siteName = (map.get("site_name") ?? "").trim() || "@";
    const siteDesc = map.get("site_desc") ?? "";
    const host = new URL(request.url).host;

    const items = rows
      .map((row) => {
        const title = (row.title ?? "").trim() || (plainTextOf(row.md).slice(0, 60) || "图片");
        const description = excerptOf(row.md, 120);
        const link = `https://${host}/post/${row.id}`;
        return (
          "<item>" +
          `<title>${escapeXml(title)}</title>` +
          `<description>${escapeXml(description)}</description>` +
          `<link>${escapeXml(link)}</link>` +
          `<guid>${row.id}</guid>` +
          // RSS 2.0 规范 pubDate 为 RFC 822 格式
          `<pubDate>${escapeXml(new Date(row.created_at).toUTCString())}</pubDate>` +
          "</item>"
        );
      })
      .join("");

    const xml =
      `<?xml version="1.0" encoding="UTF-8"?>\n` +
      "<rss version=\"2.0\"><channel>" +
      `<title>${escapeXml(siteName)}</title>` +
      `<link>${escapeXml(`https://${host}/`)}</link>` +
      `<description>${escapeXml(siteDesc)}</description>` +
      `${items}` +
      "</channel></rss>";

    return new Response(xml, {
      headers: {
        "Content-Type": "application/rss+xml; charset=utf-8",
        "Cache-Control": "public, max-age=600",
      },
    });
  } catch (err) {
    return internalError(err);
  }
}
