// 通知写入。规则（定稿）：
// 游客评论 → comment；游客回复（parentId 非空）→ reply；游客点赞 → like（无昵称）；
// 游客留言 → message（需审核，站长据此知道有待审内容）。
// 站长操作（评论/回复留言）不产生通知。
// snippet：评论/回复/留言 = md 前 120 字符；点赞 = 帖子 md 前 80 字符或 "图片"。

import { executeOn, nowMs, queryOneOn } from "@/lib/db";
import type { NotificationType } from "@/lib/types";

export interface NotificationInput {
  type: NotificationType;
  postId: number;
  actorName: string | null;
  snippet: string | null;
  /** 游客归组键（留邮箱=小写邮箱；未留邮箱=浏览器指纹；点赞等无游客行为为 null） */
  visitorKey?: string | null;
}

export async function addNotification(env: CloudflareEnv, input: NotificationInput): Promise<void> {
  await executeOn(
    env.DB,
    "INSERT INTO notifications (type, post_id, actor_name, snippet, visitor_key, unread, created_at) VALUES (?, ?, ?, ?, ?, 1, ?)",
    [input.type, input.postId, input.actorName, input.snippet, input.visitorKey ?? null, nowMs()],
  );
}

/**
 * 窗口内是否已存在同类型/同帖/同人（actor_name 相同，NULL 相等）的通知。
 * 用于写接口去重：评论/留言 60s 内不重复通知与发信；点赞 24h 内最多一条。
 * 注意用 `actor_name IS ?`：SQLite 的 IS 同时处理 NULL 相等（游客点赞 actor_name 为 null）。
 */
export async function hasRecentNotification(
  env: CloudflareEnv,
  input: { type: NotificationType; postId: number; actorName: string | null },
  windowMs: number,
): Promise<boolean> {
  const row = await queryOneOn<{ x: number }>(
    env.DB,
    "SELECT 1 AS x FROM notifications WHERE type = ? AND post_id = ? AND actor_name IS ? AND created_at > ? LIMIT 1",
    [input.type, input.postId, input.actorName, nowMs() - windowMs],
  );
  return row !== null;
}

/** 评论/回复通知摘要：md 前 120 字符 */
export function commentSnippet(md: string): string {
  return md.slice(0, 120);
}

/** 点赞通知摘要：帖子 md 前 80 字符，空则 "图片" */
export function likeSnippet(postMd: string): string {
  const text = postMd.trim();
  return text.length === 0 ? "图片" : text.slice(0, 80);
}
