// 审核白名单：某邮箱名下曾有任意一条已审核通过的评论或留言，
// 之后该邮箱提交的评论/留言/回复自动审核通过（站长内容始终自动通过，不走此查询）。

import { queryOneOn } from "@/lib/db";

export async function isApprovedEmail(db: D1Database, email: string): Promise<boolean> {
  const normalized = email.trim().toLowerCase();
  if (!normalized) return false;
  const row = await queryOneOn<{ ok: number }>(
    db,
    "SELECT EXISTS(" +
      "SELECT 1 FROM comments WHERE LOWER(email_plain) = ? AND approved = 1 " +
      "UNION ALL " +
      "SELECT 1 FROM messages WHERE LOWER(email_plain) = ? AND approved = 1 " +
      "LIMIT 1) AS ok",
    [normalized, normalized],
  );
  return (row?.ok ?? 0) === 1;
}
