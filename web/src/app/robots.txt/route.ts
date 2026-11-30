// GET /robots.txt：放行全站抓取，屏蔽站长专属页与接口，并声明 sitemap 位置。
// 绝对 URL 需要 host：取请求 Host 头（缺省回退 request.url 的 host）。

import type { NextRequest } from "next/server";

/* 随请求 host 生成，不做构建期静态生成 */
export const dynamic = "force-dynamic";

export function GET(request: NextRequest): Response {
  const host = request.headers.get("host") ?? new URL(request.url).host;
  const body =
    [
      "User-agent: *",
      "Allow: /",
      "Disallow: /settings",
      "Disallow: /notifications",
      "Disallow: /api/",
      `Sitemap: https://${host}/sitemap.xml`,
    ].join("\n") + "\n";

  return new Response(body, {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "public, max-age=3600",
    },
  });
}
