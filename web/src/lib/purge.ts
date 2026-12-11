// 软删内容的「立即彻底删除」与 Cron 期满清理共用实现（单一硬删语义）。
//
// 为什么要共用：站长点「立即删除」（跳过 7 天窗口）与窗口期满的自动清理必须得到同一结果，
// 否则两条路径会漂移（比如一边删了 R2 媒体、另一边留下孤儿对象/回复）。
//
// 约束：本模块不 import 任何 Next/别名模块 —— custom-worker.ts 以相对路径引入
// （与 email-backfill 一致），保证 Cron 与站长操作跑的是同一份代码。
//
// 硬删语义（与软删窗口期满时的清理一致）：
//  - 帖子：post_images 行 + 正文引用的 R2 媒体（content/ 需确认无别处引用）+ comments + likes
//    + notifications + posts 行
//  - 评论/留言：先级联删除其回复（回复行 deleted_at 可能为 NULL，不级联会成为不可见孤儿），再删本条

export interface PurgeEnv {
  DB: D1Database;
  R2: R2Bucket;
}

// 正文里引用、但可能没有 post_images 行的媒体（编辑框上传走 /img/content/，旧帖也可能只留行不留引用）。
const MD_R2_URL_RE = /!\[[^\]]*\]\(\s*(\/img\/(?:posts|content)\/[^)\s]+)\s*\)/g;

/** 正文里引用的本站 R2 key（去重；拒绝路径穿越） */
export function mediaKeysInMd(md: string): string[] {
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
async function contentKeyStillUsed(env: PurgeEnv, url: string, postId: number): Promise<boolean> {
  // 用 instr 而不是 LIKE：LIKE 的长模式在部分 SQLite 构建上会报 "pattern too complex"
  const other = await env.DB.prepare("SELECT COUNT(*) AS n FROM posts WHERE id <> ? AND instr(md, ?) > 0")
    .bind(postId, url)
    .first<{ n: number }>();
  if ((other?.n ?? 0) > 0) return true;
  const about = await env.DB.prepare("SELECT value FROM settings WHERE key = 'about_md'")
    .first<{ value: string }>();
  return typeof about?.value === "string" && about.value.includes(url);
}

/** 彻底删除一条帖子（调用方已知帖子存在；md 由调用方传入，省一次查询） */
async function purgePostRow(env: PurgeEnv, postId: number, md: string): Promise<void> {
  const imgs = await env.DB.prepare("SELECT key FROM post_images WHERE post_id = ?")
    .bind(postId)
    .all<{ key: string }>();
  const keys = new Set<string>();
  for (const img of imgs.results ?? []) {
    keys.add(img.key);
  }
  // 正文里引用的、没有行记录的媒体：本帖 posts/<id>/ 直接清；content/ 先查共用
  for (const key of mediaKeysInMd(md)) {
    if (keys.has(key)) continue;
    if (key.startsWith(`posts/${postId}/`)) {
      keys.add(key);
    } else if (key.startsWith("content/") && !(await contentKeyStillUsed(env, `/img/${key}`, postId))) {
      keys.add(key);
    }
  }
  for (const key of keys) {
    await env.R2.delete(key);
  }
  await env.DB.prepare("DELETE FROM post_images WHERE post_id = ?").bind(postId).run();
  await env.DB.prepare("DELETE FROM comments WHERE post_id = ?").bind(postId).run();
  await env.DB.prepare("DELETE FROM likes WHERE post_id = ?").bind(postId).run();
  // 该帖通知随硬删清理（post_id 无外键，需显式删，否则留下指向已删帖的孤儿通知）
  await env.DB.prepare("DELETE FROM notifications WHERE post_id = ?").bind(postId).run();
  await env.DB.prepare("DELETE FROM posts WHERE id = ?").bind(postId).run();
}

/** 彻底删除一条帖子（含 R2 媒体、评论、点赞、通知）；行不存在时静默返回 */
export async function purgePost(env: PurgeEnv, postId: number): Promise<void> {
  const row = await env.DB.prepare("SELECT md FROM posts WHERE id = ?").bind(postId).first<{ md: string }>();
  if (!row) return;
  await purgePostRow(env, postId, row.md);
}

/** 彻底删除一条评论：先删其回复（回复行可能未软删，留着就是不可见孤儿），再删本条 */
export async function purgeComment(env: PurgeEnv, commentId: number): Promise<void> {
  await env.DB.prepare("DELETE FROM comments WHERE parent_id = ?").bind(commentId).run();
  await env.DB.prepare("DELETE FROM comments WHERE id = ?").bind(commentId).run();
}

/** 彻底删除一条留言与它的回复（语义同 purgeComment） */
export async function purgeMessage(env: PurgeEnv, messageId: number): Promise<void> {
  await env.DB.prepare("DELETE FROM messages WHERE parent_id = ?").bind(messageId).run();
  await env.DB.prepare("DELETE FROM messages WHERE id = ?").bind(messageId).run();
}

/** Cron 期满清理：软删满 windowMs 的内容全部硬删（与站长「立即删除」同一实现） */
export async function purgeExpiredContent(env: PurgeEnv, now: number, windowMs: number): Promise<void> {
  const cutoff = now - windowMs;

  const posts = await env.DB.prepare(
    "SELECT id, md FROM posts WHERE deleted_at IS NOT NULL AND deleted_at < ?"
  )
    .bind(cutoff)
    .all<{ id: number; md: string }>();
  for (const row of posts.results ?? []) {
    await purgePostRow(env, row.id, row.md);
  }

  // 先级联删除「将被硬删的父评论」的回复，再删满期行（防不可见孤儿回复）
  const expiredComments = await env.DB.prepare(
    "SELECT id FROM comments WHERE deleted_at IS NOT NULL AND deleted_at < ?"
  )
    .bind(cutoff)
    .all<{ id: number }>();
  for (const c of expiredComments.results ?? []) {
    await purgeComment(env, c.id);
  }

  // 留言与评论对齐：同样先级联回复再删满期行
  const expiredMessages = await env.DB.prepare(
    "SELECT id FROM messages WHERE deleted_at IS NOT NULL AND deleted_at < ?"
  )
    .bind(cutoff)
    .all<{ id: number }>();
  for (const m of expiredMessages.results ?? []) {
    await purgeMessage(env, m.id);
  }
}
