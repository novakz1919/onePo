// 管理接口鉴权：校验 Cloudflare Access 注入的 JWT（RS256 + JWKS）。
// Access 已在边缘做路径级拦截，这里二次校验并 fail closed；
// 本地开发可用 ADMIN_BYPASS=1 跳过：必须同时满足本机地址 + 无 cf-connecting-ip，
// 生产域名（非 localhost）与 `Host: localhost` 伪造均不生效。
// 写方法（非 GET/HEAD）另加 CSRF 防线：Origin 同源 + Sec-Fetch-Site 非跨站 + X-Requested-With: fetch。

import { getEnv } from "@/lib/db";
import { fail, isLocalHost } from "@/lib/http";

const JWKS_TTL_MS = 60 * 60 * 1000;
const B64_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

interface JwkEntry {
  kid?: string;
  kty?: string;
  alg?: string;
  use?: string;
  n?: string;
  e?: string;
}

interface AccessPayload {
  exp?: unknown;
  aud?: unknown;
  [key: string]: unknown;
}

/** 手写 base64url → Uint8Array（无第三方依赖） */
function base64UrlToBytes(input: string): Uint8Array<ArrayBuffer> {
  const normalized = input.replace(/-/g, "+").replace(/_/g, "/").replace(/=+$/, "");
  const bytes: number[] = [];
  let buffer = 0;
  let bits = 0;
  for (const ch of normalized) {
    const value = B64_ALPHABET.indexOf(ch);
    if (value < 0) throw new Error("invalid base64url input");
    buffer = (buffer << 6) | value;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((buffer >>> bits) & 0xff);
    }
  }
  return new Uint8Array(bytes);
}

function decodeJsonSegment<T>(segment: string): T | null {
  try {
    const bytes = base64UrlToBytes(segment);
    return JSON.parse(new TextDecoder().decode(bytes)) as T;
  } catch {
    return null;
  }
}

// JWKS 模块级缓存 1 小时（按 kid 匹配时直接取缓存的 keys）
let jwksCache: { fetchedAt: number; keys: JwkEntry[] } | null = null;

async function fetchJwks(teamDomain: string): Promise<JwkEntry[]> {
  const now = Date.now();
  if (jwksCache && now - jwksCache.fetchedAt < JWKS_TTL_MS) {
    return jwksCache.keys;
  }
  const res = await fetch(`https://${teamDomain}/cdn-cgi/access/certs`);
  if (!res.ok) {
    throw new Error(`JWKS fetch failed: ${res.status}`);
  }
  const body = (await res.json()) as { keys?: unknown };
  const keys = Array.isArray(body.keys) ? (body.keys as JwkEntry[]) : [];
  jwksCache = { fetchedAt: now, keys };
  return keys;
}

/** 校验 RS256 JWT。返回 null = 有效；否则返回失败原因码（不含任何令牌内容，可安全入日志）。
 *  导出供 admin.test.ts 以本地生成的 RSA 密钥对 + 桩 JWKS 覆盖校验路径。 */
export async function verifyAccessJwt(token: string, teamDomain: string, audience: string): Promise<string | null> {
  const parts = token.split(".");
  if (parts.length !== 3) return "malformed";
  const rawHeader = parts[0];
  const rawPayload = parts[1];
  const rawSignature = parts[2];

  const header = decodeJsonSegment<{ kid?: unknown; alg?: unknown; typ?: unknown }>(rawHeader);
  if (!header) return "header:decode";
  if (header.alg !== "RS256") return `header:alg:${String(header.alg)}`;
  if (typeof header.kid !== "string" || header.kid.length === 0) return `header:kid:${typeof header.kid}`;
  // typ：存在且非 "JWT" 才拒绝（不强依赖 typ 做安全断言，alg+kid+签名+iss+aud+exp 已绑定令牌）
  if (header.typ !== undefined && header.typ !== "JWT") return `header:typ:${String(header.typ)}`;

  const payload = decodeJsonSegment<AccessPayload>(rawPayload);
  if (!payload) return "payload";
  const exp = payload.exp;
  if (typeof exp !== "number" || !Number.isFinite(exp) || Date.now() / 1000 >= exp) {
    return "exp";
  }
  const aud = payload.aud;
  const audOk =
    typeof aud === "string" ? aud === audience : Array.isArray(aud) ? aud.some((v) => v === audience) : false;
  if (!audOk) return "aud";

  // iss 必须是团队域（官方格式 https://<team>.cloudflareaccess.com）
  const iss = payload.iss;
  if (iss !== `https://${teamDomain}`) return "iss";

  // nbf（若存在）不得在未来
  const nbf = payload.nbf;
  if (typeof nbf === "number" && Number.isFinite(nbf) && Date.now() / 1000 < nbf) return "nbf";

  let signature: Uint8Array<ArrayBuffer>;
  try {
    signature = base64UrlToBytes(rawSignature);
  } catch {
    return "signature";
  }

  let keys: JwkEntry[];
  try {
    keys = await fetchJwks(teamDomain);
  } catch (err) {
    console.error("admin_auth_fail:jwks", err instanceof Error ? err.message : String(err));
    return "jwks";
  }
  const key = keys.find((k) => k.kid === header.kid);
  if (!key || typeof key.n !== "string" || typeof key.e !== "string") {
    return "nokey";
  }

  try {
    const jwk: JsonWebKey = { kty: "RSA", alg: "RS256", use: "sig", n: key.n, e: key.e };
    const cryptoKey = await crypto.subtle.importKey(
      "jwk",
      jwk,
      { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
      false,
      ["verify"],
    );
    const data = new TextEncoder().encode(`${rawHeader}.${rawPayload}`);
    const ok = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", cryptoKey, signature, data);
    return ok ? null : "sigverify";
  } catch {
    return "crypto";
  }
}

function unauthorized(): Response {
  return fail(401, "未登录或会话过期", { "Cache-Control": "no-store" });
}

function forbiddenOrigin(): Response {
  return fail(403, "请求来源不受信任", { "Cache-Control": "no-store" });
}

/**
 * 请求是否明确来自跨站：
 * - Sec-Fetch-Site = cross-site → true（现代浏览器自动携带）
 * - 有 Origin 且与请求 host 不同 → true；Origin 无法解析 → true（fail closed）
 * - 无 Origin 且无 Sec-Fetch-Site → false（同源导航/原生表单）
 * 注意：Access 的 CF_Authorization Cookie 是 SameSite=None，跨站请求也会被
 * Cloudflare 边缘注入 Cf-Access-Jwt-Assertion，因此「JWT 有效」≠「请求同源」，
 * 任何按站长态分流跳过的公开写接口都必须先过本判定。
 */
export function isCrossSiteRequest(request: Request): boolean {
  if (request.headers.get("sec-fetch-site") === "cross-site") return true;
  const origin = request.headers.get("origin");
  if (!origin) return false;
  try {
    return new URL(origin).host !== new URL(request.url).host;
  } catch {
    return true;
  }
}

/**
 * 写方法 CSRF 防线（GET/HEAD 无需，登录回跳是跨站导航）：
 * 1. Sec-Fetch-Site 为 cross-site → 拒绝（现代浏览器自动携带）
 * 2. Origin 存在且与请求 host 不一致 → 拒绝
 * 3. 必须携带 X-Requested-With: fetch（跨站表单无法设置自定义头）
 */
function rejectCrossSiteWrite(request: Request): Response | null {
  const method = request.method.toUpperCase();
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") return null;
  if (isCrossSiteRequest(request)) return forbiddenOrigin();
  if (request.headers.get("x-requested-with") !== "fetch") return forbiddenOrigin();
  return null;
}

/**
 * 本地开发旁路判定：ADMIN_BYPASS=1 且请求来自本机且无 Cloudflare 边缘注入的 cf-connecting-ip。
 * 生产请求恒带 cf-connecting-ip，因此 Host 伪造 `Host: localhost` 无法触发旁路。
 */
function isDevBypass(request: Request, env: CloudflareEnv): boolean {
  return env.ADMIN_BYPASS === "1" && isLocalHost(request) && !request.headers.get("cf-connecting-ip");
}

/**
 * 管理路由守卫：null = 放行；否则返回 401（fail closed）。
 */
export async function requireAdmin(request: Request): Promise<Response | null> {
  try {
    const env = await getEnv();
    if (isDevBypass(request, env)) {
      return null;
    }
    const jwt = request.headers.get("Cf-Access-Jwt-Assertion");
    if (!jwt) {
      return unauthorized();
    }
    const teamDomain = env.CF_ACCESS_TEAM_DOMAIN;
    const aud = env.CF_ACCESS_AUD;
    if (!teamDomain || !aud) {
      console.error("admin_auth_fail:no_secrets");
      return unauthorized();
    }
    const reason = await verifyAccessJwt(jwt, teamDomain, aud);
    if (reason !== null) {
      // 原因码不含令牌内容，用于 wrangler tail 诊断
      console.error(`admin_auth_fail:${reason}`);
      return unauthorized();
    }
    return rejectCrossSiteWrite(request);
  } catch (err) {
    console.error("requireAdmin failed:", err);
    return unauthorized();
  }
}

/**
 * 站长态探测（不失败，返回布尔）：公开接口按站长态分流用（如站长跳过 Turnstile）。
 * 本地旁路条件见 isDevBypass；生产依赖 Access 注入的 JWT 头，校验失败一律 false。
 */
export async function isAdminRequest(request: Request): Promise<boolean> {
  try {
    const env = await getEnv();
    if (isDevBypass(request, env)) return true;
    const jwt = request.headers.get("Cf-Access-Jwt-Assertion");
    if (!jwt) return false;
    const teamDomain = env.CF_ACCESS_TEAM_DOMAIN;
    const aud = env.CF_ACCESS_AUD;
    if (!teamDomain || !aud) return false;
    return (await verifyAccessJwt(jwt, teamDomain, aud)) === null;
  } catch {
    return false;
  }
}
