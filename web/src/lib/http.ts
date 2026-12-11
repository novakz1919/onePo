// 路由公共工具：JSON 响应、分页参数、Cookie、请求体读取。

import { NextResponse } from "next/server";

import { PAGE_SIZE } from "@/lib/constants";
import type { Paged } from "@/lib/types";

/** 全站分页大小（契约：pageSize 恒 10；单一真源见 lib/constants.ts） */
export { PAGE_SIZE };

export function ok(data: unknown, status = 200, headers?: HeadersInit): NextResponse {
  return NextResponse.json(data, { status, headers });
}

export function fail(status: number, error: string, headers?: HeadersInit): NextResponse {
  return NextResponse.json({ error }, { status, headers });
}

/** 带错误码的失败响应（前端按 code 分派，如 turnstile_required 弹验证窗） */
export function failWithCode(
  status: number,
  error: string,
  code: string,
  headers?: HeadersInit,
): NextResponse {
  return NextResponse.json({ error, code }, { status, headers });
}

/** 兜底 500：记日志并返回统一错误体 */
export function internalError(err: unknown): NextResponse {
  console.error(err);
  return fail(500, "服务器错误");
}

/** page 参数：整数且 ≥1，否则回退 1 */
export function pageFrom(searchParams: URLSearchParams): number {
  const raw = Number.parseInt(searchParams.get("page") ?? "", 10);
  return Number.isInteger(raw) && raw > 0 ? raw : 1;
}

/** cpage 参数（帖子详情评论分页）：规则同 page */
export function cpageFrom(searchParams: URLSearchParams): number {
  const raw = Number.parseInt(searchParams.get("cpage") ?? "", 10);
  return Number.isInteger(raw) && raw > 0 ? raw : 1;
}

/** 路径参数 id 解析：正整数，否则 null */
export function parseId(value: string | undefined): number | null {
  if (!value) return null;
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : null;
}

/** 组装分页响应体 */
export function paged<T>(items: T[], page: number, total: number): Paged<T> {
  return { items, page, pageSize: PAGE_SIZE, total, totalPages: Math.ceil(total / PAGE_SIZE) };
}

/** 读取 JSON 请求体；空体/非法 JSON 返回 null（调用方转 400） */
export async function readJson(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    return null;
  }
}

/** 读取请求 Cookie 指定键值（无则 null） */
export function cookieOf(request: Request, name: string): string | null {
  const header = request.headers.get("cookie");
  if (!header) return null;
  for (const part of header.split(";")) {
    const eq = part.indexOf("=");
    if (eq < 0) continue;
    if (part.slice(0, eq).trim() !== name) continue;
    const raw = part.slice(eq + 1).trim();
    try {
      return decodeURIComponent(raw);
    } catch {
      return raw;
    }
  }
  return null;
}

/** 读取匿名身份 Cookie（点赞防重用） */
export function anonIdOf(request: Request): string | null {
  return cookieOf(request, "anon_id");
}

/** 契约规定的 anon_id Cookie 头格式（secure=true 时追加 Secure，生产 https 生效） */
export function anonCookieHeader(id: string, secure: boolean): string {
  return `anon_id=${id}; Path=/; HttpOnly; SameSite=Lax; Max-Age=31536000${secure ? "; Secure" : ""}`;
}

/** 邮箱所有权通过标记 Cookie（email_ok）：值由服务端 HMAC 签发（exp.b64(email).sig），7 天有效 */
export function emailOkCookieHeader(value: string, secure: boolean): string {
  return `email_ok=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=604800${secure ? "; Secure" : ""}`;
}

/** 请求 host 是否 https（决定种 Secure Cookie） */
export function isSecureRequest(request: Request): boolean {
  const url = new URL(request.url);
  return url.protocol === "https:";
}

/** 是否本地开发地址（*_BYPASS 旁路仅在此放行，生产域名一律失效） */
export function isLocalHost(request: Request): boolean {
  const host = new URL(request.url).hostname;
  return host === "localhost" || host === "127.0.0.1" || host === "[::1]" || host === "::1";
}
