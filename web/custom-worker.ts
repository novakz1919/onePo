// Cloudflare Workers 自定义入口（OpenNext custom worker 模式）。
// 职责：
//  1. fetch 层拦截 /favicon.ico、/static/logo、/img/*，直接从 R2 出图/出视频（支持 HTTP Range）
//  2. scheduled（Cron）：软删除满 7 天硬删 + 清理 R2 图片
// 其余请求原样交给 OpenNext 生成的 Next.js handler。
// 本文件不参与 tsc/eslint 检查（见 tsconfig exclude / eslint ignores）。
// @ts-ignore .open-next/worker.js 由 opennextjs-cloudflare build 生成
import handler from "./.open-next/worker.js";

interface Env {
  DB: D1Database;
  R2: R2Bucket;
  PURGE_AFTER_MS?: string;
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

// 正文里引用、但可能没有 post_images 行的媒体（编辑框上传走 /img/content/，旧帖也可能只留行不留引用）。
const MD_R2_URL_RE = /!\[[^\]]*\]\(\s*(\/img\/(?:posts|content)\/[^)\s]+)\s*\)/g;

/** 正文里引用的本站 R2 key（去重；拒绝路径穿越） */
function mediaKeysInMd(md: string): string[] {
  const seen = new Set<string>();
  const keys: string[] = [];
  for (const m of md.matchAll(MD_R2_URL_RE)) {
    // 允许正文里带 ?v= / #t= 之类的查询：R2 key 本身不含这些片段
    const key = m[1].replace(/^\/img\//, "").replace(/[?#].*$/, "");
    if (key.includes("..") || seen.has(key)) continue;
    seen.add(key);
    keys.push(key);
  }
  return keys;
}

/** content/ 的对象可能与关于页或其他帖子共用：删前确认没有别处引用 */
async function contentKeyStillUsed(env: Env, url: string, postId: number): Promise<boolean> {
  // 用 instr 而不是 LIKE：LIKE 的长模式在部分 SQLite 构建上会报 "pattern too complex"
  const other = await env.DB.prepare("SELECT COUNT(*) AS n FROM posts WHERE id <> ? AND instr(md, ?) > 0")
    .bind(postId, url)
    .first<{ n: number }>();
  if ((other?.n ?? 0) > 0) return true;
  const about = await env.DB.prepare("SELECT value FROM settings WHERE key = 'about_md'")
    .first<{ value: string }>();
  return typeof about?.value === "string" && about.value.includes(url);
}

// 硬删除软删满期的帖子（连带 R2 图片/视频、评论、点赞）与评论/留言。
// 父评论被硬删时先级联删除其回复（回复行 deleted_at 为 NULL，否则成为不可见孤儿）。
async function purgeDeleted(env: Env, now: number): Promise<void> {
  const cutoff = now - purgeWindow(env);

  const posts = await env.DB.prepare(
    "SELECT id, md FROM posts WHERE deleted_at IS NOT NULL AND deleted_at < ?"
  )
    .bind(cutoff)
    .all();
  for (const row of posts.results as { id: number; md: string }[]) {
    const imgs = await env.DB.prepare("SELECT key FROM post_images WHERE post_id = ?")
      .bind(row.id)
      .all();
    const keys = new Set<string>();
    for (const img of imgs.results as { key: string }[]) {
      keys.add(img.key);
    }
    // 正文里引用的、没有行记录的媒体：本帖 posts/<id>/ 直接清；content/ 先查共用
    for (const key of mediaKeysInMd(row.md)) {
      if (keys.has(key)) continue;
      if (key.startsWith(`posts/${row.id}/`)) {
        keys.add(key);
      } else if (key.startsWith("content/") && !(await contentKeyStillUsed(env, `/img/${key}`, row.id))) {
        keys.add(key);
      }
    }
    for (const key of keys) {
      await env.R2.delete(key);
    }
    await env.DB.prepare("DELETE FROM post_images WHERE post_id = ?").bind(row.id).run();
    await env.DB.prepare("DELETE FROM comments WHERE post_id = ?").bind(row.id).run();
    await env.DB.prepare("DELETE FROM likes WHERE post_id = ?").bind(row.id).run();
    // 该帖通知随硬删清理（post_id 无外键，需显式删，否则留下指向已删帖的孤儿通知）
    await env.DB.prepare("DELETE FROM notifications WHERE post_id = ?").bind(row.id).run();
    await env.DB.prepare("DELETE FROM posts WHERE id = ?").bind(row.id).run();
  }

  // 先级联删除「将被硬删的父评论」的回复，再删满期行
  const expiredComments = await env.DB.prepare(
    "SELECT id FROM comments WHERE deleted_at IS NOT NULL AND deleted_at < ?"
  )
    .bind(cutoff)
    .all();
  for (const c of expiredComments.results as { id: number }[]) {
    await env.DB.prepare("DELETE FROM comments WHERE parent_id = ?").bind(c.id).run();
  }
  await env.DB.prepare("DELETE FROM comments WHERE deleted_at IS NOT NULL AND deleted_at < ?")
    .bind(cutoff)
    .run();
  // 留言与评论对齐：先级联删除「将被硬删的父留言」的回复，再删满期行（防不可见孤儿回复）
  await env.DB.prepare(
    "DELETE FROM messages WHERE parent_id IN (SELECT id FROM messages WHERE deleted_at IS NOT NULL AND deleted_at < ?)"
  )
    .bind(cutoff)
    .run();
  await env.DB.prepare("DELETE FROM messages WHERE deleted_at IS NOT NULL AND deleted_at < ?")
    .bind(cutoff)
    .run();
  // 限流窗口行：保留 7 天（远长于窗口本身），过期即可清
  await env.DB.prepare("DELETE FROM rate_limits WHERE window_start < ?")
    .bind(now - 7 * DAY_MS)
    .run();
}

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

    return handler.fetch(request, env, ctx);
  },

  async scheduled(_event: ScheduledController, env: Env, _ctx: ExecutionContext): Promise<void> {
    await purgeDeleted(env, Date.now());
  },
} satisfies ExportedHandler<Env>;
