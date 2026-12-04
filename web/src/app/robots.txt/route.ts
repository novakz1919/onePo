// GET /robots.txt：自定义内容（设置页「爬虫规则」子页）整体替换；空则回退内置默认
// （放行全站、屏蔽站长专属页与接口、声明 sitemap）。Sitemap 按请求 host 注入。

import { getCloudflareContext } from "@opennextjs/cloudflare";
import type { NextRequest } from "next/server";

import { effectiveRobots } from "@/lib/robots";
import { readSettingsMap } from "@/lib/settings";

/* 随请求 host 生成，不做构建期静态生成 */
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest): Promise<Response> {
  const host = request.headers.get("host") ?? new URL(request.url).host;
  let body: string;
  try {
    const { env } = await getCloudflareContext();
    const map = await readSettingsMap(env.DB);
    body = effectiveRobots(map.get("robots_txt") ?? "", `https://${host}/sitemap.xml`);
  } catch {
    body = effectiveRobots("", `https://${host}/sitemap.xml`);
  }
  return new Response(body, {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "public, max-age=3600",
    },
  });
}
