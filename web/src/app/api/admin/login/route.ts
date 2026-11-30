// GET /api/admin/login?next=... → 302
// Access 已放行才会执行到；next 白名单：仅允许解析后仍在本域的相对路径，默认 "/"。
// 拒绝含 "\" 的值（URL 解析器把 \ 当 /，"next=/\evil.com" 会解析成 https://evil.com/）。

import { getCloudflareContext } from "@opennextjs/cloudflare";
import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

import { requireAdmin } from "@/lib/admin";

export async function GET(request: NextRequest): Promise<Response> {
  const { env } = await getCloudflareContext();
  void env; // 本接口无需绑定，仅按统一约定获取上下文
  const denied = await requireAdmin(request);
  if (denied) return denied;
  const raw = request.nextUrl.searchParams.get("next") ?? "/";
  let target = "/";
  // 拒绝控制字符（防 header 注入类输入）与反斜杠（URL 解析器把 \ 当 /）
  if (raw.startsWith("/") && !raw.startsWith("//") && !raw.includes("\\") && !/[\u0000-\u001f]/.test(raw)) {
    try {
      const resolved = new URL(raw, request.url);
      // 最终校验：解析后的 origin 必须仍是本站
      if (resolved.origin === new URL(request.url).origin) {
        target = resolved.pathname + resolved.search;
      }
    } catch {
      target = "/";
    }
  }
  return NextResponse.redirect(new URL(target, request.url), 302);
}
