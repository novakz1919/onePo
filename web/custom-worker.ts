// Cloudflare Workers 自定义入口（OpenNext custom worker 模式）。
// 职责：
//  1. fetch 层拦截 /favicon.ico、/static/logo、/img/*，直接从 R2 出图/出视频（支持 HTTP Range）
//  2. fetch 层给 HTML 文档统一注入安全响应头（SEC-002）
//  3. scheduled（Cron）：软删除满 7 天硬删 + 清理 R2 图片 + 存量明文邮箱加密回填（SEC-006）
// 其余请求原样交给 OpenNext 生成的 Next.js handler。
// 本文件不参与 tsc/eslint 检查（见 tsconfig exclude / eslint ignores）。
// @ts-ignore .open-next/worker.js 由 opennextjs-cloudflare build 生成
import handler from "./.open-next/worker.js";
// 与 Next 侧共用同一套邮箱加密实现（SEC-006 的 Cron 回填）；该模块只依赖 ./base64url，无别名引用。
import { backfillEncryptedEmails } from "./src/lib/email-backfill";
// 与站长「立即删除」共用同一套硬删实现（R2 媒体、级联回复、关联数据）；同样用相对路径引入。
import { purgeExpiredContent } from "./src/lib/purge";

interface Env {
  DB: D1Database;
  R2: R2Bucket;
  PURGE_AFTER_MS?: string;
  TURNSTILE_SECRET?: string;
}

const DAY_MS = 24 * 60 * 60 * 1000;

function purgeWindow(env: Env): number {
  const v = Number(env.PURGE_AFTER_MS);
  return Number.isFinite(v) && v > 0 ? v : 7 * DAY_MS;
}

// /img/ 读出侧白名单：只放行内容图片/视频（posts/<id>/<uuid>.<ext>）与通用媒体（content/<uuid>.<ext>）。
// 桶内其他 key（logo、favicon、任何未来新增对象）一律不可经 /img/ 读取。
const IMG_KEY_RE =
  /^(posts\/\d+\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(png|jpg|webp|gif|mp4|webm|mov)|content\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(png|jpg|webp|gif|mp4|webm|mov))$/;

// 扩展名 → Content-Type 兜底（R2 对象自带 httpMetadata 时优先用它的；含视频类型）
const EXT_MIME: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
  ico: "image/x-icon",
  mp4: "video/mp4",
  webm: "video/webm",
  mov: "video/quicktime",
};

function contentTypeOf(key: string, fallback?: string): string {
  const dot = key.lastIndexOf(".");
  const ext = dot < 0 ? "" : key.slice(dot + 1).toLowerCase();
  return EXT_MIME[ext] ?? fallback ?? "application/octet-stream";
}

interface ByteRange {
  start: number;
  end: number;
}

// 解析单区间 Range 头（bytes=start-end / bytes=start- / bytes=-suffix）。
// 返回 "invalid" 表示语法非法或越界（调用方回 416）。
function parseRange(header: string, size: number): ByteRange | "invalid" {
  // 多区间（bytes=0-1,5-6）本实现按 RFC 只处理首段，不能因为不支持就回 416
  const raw = header.trim().split(",")[0]!.trim();
  const match = /^bytes=(\d*)-(\d*)$/.exec(raw);
  if (!match) return "invalid";
  const startRaw = match[1];
  const endRaw = match[2];
  if (startRaw === "" && endRaw === "") return "invalid";
  if (size === 0) return "invalid";
  if (startRaw === "") {
    // 后缀区间：取末尾 endRaw 字节
    const suffix = Number(endRaw);
    if (!Number.isFinite(suffix) || suffix <= 0) return "invalid";
    return { start: Math.max(size - suffix, 0), end: size - 1 };
  }
  const start = Number(startRaw);
  if (!Number.isFinite(start) || start >= size) return "invalid";
  if (endRaw === "") return { start, end: size - 1 };
  const end = Number(endRaw);
  // 末尾可能是 2^63-1 这类超大值（超出安全整数但可夹到 size-1），不能用 SafeInteger 拒掉
  if (!Number.isFinite(end) || end < start) return "invalid";
  return { start, end: Math.min(end, size - 1) };
}

function notFound(): Response {
  return new Response("Not found", {
    status: 404,
    headers: { "cache-control": "no-store", "x-content-type-options": "nosniff" },
  });
}

// ===== 安全响应头（SEC-002）=====
// 只给 `text/html` 文档注入：JSON/RSC/图片不带这些头，避免无谓副作用。
// CSP 只上三条确定性最高的指令——frame-ancestors 关掉 iframe 嵌套（点击劫持 → 绕过 CSRF 的那条链），
// object-src / base-uri 关掉注入型载体；不含 script-src（Turnstile 与 Next 的 inline bootstrap 需要），
// 后续要收紧时再按 nonce 迭代。
// X-Frame-Options 保留为老浏览器兜底（与 frame-ancestors 同义）。
const HTML_SECURITY_HEADERS: Record<string, string> = {
  "content-security-policy": "frame-ancestors 'none'; object-src 'none'; base-uri 'none'",
  "x-frame-options": "DENY",
  "referrer-policy": "strict-origin-when-cross-origin",
  "x-content-type-options": "nosniff",
  "strict-transport-security": "max-age=31536000; includeSubDomains",
};

function withHtmlSecurityHeaders(res: Response): Response {
  const contentType = res.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().includes("text/html")) return res;
  const headers = new Headers(res.headers);
  for (const [name, value] of Object.entries(HTML_SECURITY_HEADERS)) headers.set(name, value);
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}

// 从 R2 出对象；支持 Range（视频拖动进度与 iOS 播放必需）与 HEAD（只回头部不带 body）。
// 无 Range：200 全量；有 Range：206 + Content-Range；Range 非法/越界：416 + Content-Range: bytes */<size>。
async function serveFromR2(
  env: Env,
  key: string,
  cacheControl: string,
  request: Request,
  defaultContentType?: string
): Promise<Response> {
  const rangeHeader = request.headers.get("range");
  const headOnly = request.method === "HEAD";
  const baseHeaders = (extra: Record<string, string>): Record<string, string> => ({
    "cache-control": cacheControl,
    "x-content-type-options": "nosniff",
    "accept-ranges": "bytes",
    ...extra,
  });

  // 普通 GET（无 Range）：直接取全量对象，obj.size 即全量字节数
  if (!headOnly && (rangeHeader === null || rangeHeader.trim() === "")) {
    const obj = await env.R2.get(key);
    if (!obj) return notFound();
    return new Response(obj.body, {
      headers: baseHeaders({
        "content-type": obj.httpMetadata?.contentType ?? contentTypeOf(key, defaultContentType),
        etag: obj.httpEtag,
        "content-length": String(obj.size),
      }),
    });
  }

  // HEAD 或带 Range：先 head 拿全量大小（Content-Range / Content-Length 都需要 total）
  const meta = await env.R2.head(key);
  if (!meta) return notFound();
  const contentType = meta.httpMetadata?.contentType ?? contentTypeOf(key, defaultContentType);
  const total = meta.size;

  if (rangeHeader === null || rangeHeader.trim() === "") {
    // 仅 HEAD：与 200 全量同头，不带 body
    return new Response(null, {
      status: 200,
      headers: baseHeaders({
        "content-type": contentType,
        etag: meta.httpEtag,
        "content-length": String(total),
      }),
    });
  }

  const parsed = parseRange(rangeHeader, total);
  if (parsed === "invalid") {
    return new Response(null, {
      status: 416,
      headers: baseHeaders({ "content-range": `bytes */${total}` }),
    });
  }

  const length = parsed.end - parsed.start + 1;
  const contentRange = `bytes ${parsed.start}-${parsed.end}/${total}`;
  if (headOnly) {
    return new Response(null, {
      status: 206,
      headers: baseHeaders({
        "content-type": contentType,
        etag: meta.httpEtag,
        "content-range": contentRange,
        "content-length": String(length),
      }),
    });
  }
  // 只读请求的区间（R2 ranged get），避免大视频整段读入内存
  const obj = await env.R2.get(key, { range: { offset: parsed.start, length } });
  if (!obj) return notFound();
  return new Response(obj.body, {
    status: 206,
    headers: baseHeaders({
      "content-type": contentType,
      etag: obj.httpEtag,
      "content-range": contentRange,
      "content-length": String(length),
    }),
  });
}

// 硬删除软删满期的帖子（连带 R2 图片/视频、评论、点赞）与评论/留言的实现在 src/lib/purge.ts，
// 与站长「立即删除」共用同一份代码（见该文件头注释）。

// ===== 存量明文邮箱加密回填（SEC-006）=====
// 0011 迁移只加了 email_enc 列，历史行仍是 email_plain 明文；这里每轮（每小时）限量加密若干行，
// 写入密文与清空明文在同一条 UPDATE 里完成，不留「两份都有」的中间态。
// 具体实现与限额在 src/lib/email-backfill.ts（单测覆盖；相对路径引入，Cron 与 Next 侧同一实现）。

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    const { pathname } = url;

    if (pathname === "/favicon.ico") {
      // 短缓存：logo 覆盖后 1 小时内生效（避免引入缓存清除 API token）
      return serveFromR2(env, "site/favicon.ico", "public, max-age=3600", request, "image/x-icon");
    }
    if (pathname === "/static/logo") {
      // URL 带 ?v=<logo_version> 破缓存，长缓存安全
      return serveFromR2(env, "site/logo", "public, max-age=31536000, immutable", request, "image/png");
    }
    if (pathname.startsWith("/img/")) {
      const key = pathname.slice("/img/".length);
      if (!IMG_KEY_RE.test(key)) {
        return new Response("Bad request", { status: 400 });
      }
      // 不落 Cache API：删除/回收后 R2 已清，缓存层会造成陈旧图片残留；
      // 响应头 immutable + 长缓存，浏览器本地缓存照常生效。
      return serveFromR2(env, key, "public, max-age=31536000, immutable", request);
    }

    // 统一出口：HTML 文档注入安全响应头（SEC-002）
    return withHtmlSecurityHeaders(await handler.fetch(request, env, ctx));
  },

  async scheduled(_event: ScheduledController, env: Env, _ctx: ExecutionContext): Promise<void> {
    const now = Date.now();
    // 软删满期内容硬删（含 R2 媒体与级联回复）；与站长「立即删除」同一实现
    await purgeExpiredContent(env, now, purgeWindow(env));
    // 限流窗口行：保留 7 天（远长于窗口本身），过期即可清
    await env.DB.prepare("DELETE FROM rate_limits WHERE window_start < ?")
      .bind(now - 7 * DAY_MS)
      .run();
    // 过期的游客邮箱验证码（0010 表）：验证码本身 10 分钟有效，过期行无保留价值
    await env.DB.prepare("DELETE FROM email_codes WHERE expires_at < ?")
      .bind(now)
      .run();
    await backfillEncryptedEmails(env.DB, env.TURNSTILE_SECRET);
  },
} satisfies ExportedHandler<Env>;
