// 审核白名单与评论管理查询。
// 白名单：某 visitor_key（留邮箱=小写邮箱；未留邮箱=浏览器指纹）名下曾有任意一条
// 「已审核通过且未删除」的评论或留言，之后该游客提交的内容自动审核通过（站长内容始终自动通过）。
// 全部条目被删除（含软删）后白名单失效，再次发言需重新审核。
// 批量通过：站长审核某游客名下任意一条待审核评论/留言时，该 visitor_key 名下所有待审核
// 评论与留言（含回复）一并通过——只需点一次，且只向该游客发一次审核通过邮件。

import { executeOn, queryAllOn, queryOneOn } from "@/lib/db";
import { PAGE_SIZE } from "@/lib/http";
import { toIso } from "@/lib/json";
import { sendSiteMail, visitorReplyMail } from "@/lib/mailer";
import type { ModerationItem } from "@/lib/types";

/** 白名单：留邮箱按小写邮箱；未留邮箱按 visitor_key（指纹）——名下曾有任意一条
    「已审核通过且未删除」的评论或留言，之后该游客提交的内容自动审核通过（站长内容始终自动通过）。 */
export async function isApprovedVisitor(
  db: D1Database,
  email: string,
  visitorKey: string,
): Promise<boolean> {
  const normalized = email.trim().toLowerCase();
  if (normalized) {
    const row = await queryOneOn<{ ok: number }>(
      db,
      "SELECT EXISTS(" +
        "SELECT 1 FROM comments WHERE LOWER(email_plain) = ? AND approved = 1 AND deleted_at IS NULL " +
        "UNION ALL " +
        "SELECT 1 FROM messages WHERE LOWER(email_plain) = ? AND approved = 1 AND deleted_at IS NULL " +
        "LIMIT 1) AS ok",
      [normalized, normalized],
    );
    return (row?.ok ?? 0) === 1;
  }
  if (!visitorKey) return false;
  const row = await queryOneOn<{ ok: number }>(
    db,
    "SELECT EXISTS(" +
      "SELECT 1 FROM comments WHERE visitor_key = ? AND approved = 1 AND deleted_at IS NULL " +
      "UNION ALL " +
      "SELECT 1 FROM messages WHERE visitor_key = ? AND approved = 1 AND deleted_at IS NULL " +
      "LIMIT 1) AS ok",
    [visitorKey, visitorKey],
  );
  return (row?.ok ?? 0) === 1;
}

/** 刚被批量通过的回复（用于审核通过后通知被回复者） */
export interface PendingReply {
  /** 来源表（决定查哪张表取目标邮箱） */
  source: "comment" | "message";
  /** 被回复的条目 id */
  targetId: number;
  /** 回复正文（邮件摘要用） */
  replyMd: string;
}

/**
 * 批量通过某 visitor_key 名下所有待审核评论与留言（含回复）。
 * 先收集待审核的回复（审核通过后需通知被回复者），再统一通过。
 * visitor_key 为空时不做任何事（无法归组）。
 */
export async function approveGuestPending(
  db: D1Database,
  visitorKey: string,
): Promise<PendingReply[]> {
  if (!visitorKey) return [];
  const pendingReplies = await queryAllOn<PendingReply>(
    db,
    "SELECT 'comment' AS source, reply_to_id AS targetId, md AS replyMd FROM comments " +
      "WHERE visitor_key = ? AND approved = 0 AND deleted_at IS NULL AND reply_to_id IS NOT NULL " +
      "UNION ALL " +
      "SELECT 'message' AS source, reply_to_id AS targetId, md AS replyMd FROM messages " +
      "WHERE visitor_key = ? AND approved = 0 AND deleted_at IS NULL AND reply_to_id IS NOT NULL",
    [visitorKey, visitorKey],
  );
  await executeOn(
    db,
    "UPDATE comments SET approved = 1 WHERE visitor_key = ? AND approved = 0 AND deleted_at IS NULL",
    [visitorKey],
  );
  await executeOn(
    db,
    "UPDATE messages SET approved = 1 WHERE visitor_key = ? AND approved = 0 AND deleted_at IS NULL",
    [visitorKey],
  );
  return pendingReplies;
}

/**
 * 审核通过后通知被回复者：每条待审回复按目标邮箱去重发信（评论/留言各自挂链）。
 * 目标未留邮箱（C 游客）不发；只通知直接被回复者本人（reply_to_id 目标）。
 */
export async function notifyApprovedReplyTargets(
  env: CloudflareEnv,
  execCtx: { waitUntil: (p: Promise<unknown>) => void },
  pending: PendingReply[],
  host: string,
  siteName: string,
): Promise<void> {
  const notified = new Set<string>();
  for (const pr of pending) {
    const row = await queryOneOn<{ email_plain: string | null; name: string; post_id: number | null }>(
      env.DB,
      `SELECT email_plain, name, post_id FROM ${pr.source === "comment" ? "comments" : "messages"} WHERE id = ?`,
      [pr.targetId],
    );
    const email = row?.email_plain?.trim();
    if (!email || notified.has(email.toLowerCase())) continue;
    notified.add(email.toLowerCase());
    const link =
      pr.source === "comment"
        ? `https://${host}/post/${row?.post_id ?? 0}`
        : `https://${host}/guestbook`;
    execCtx.waitUntil(
      (async () => {
        await sendSiteMail(
          env,
          email,
          visitorReplyMail(
            { siteName, siteUrl: `https://${host}` },
            pr.source === "comment" ? "评论" : "留言",
            row?.name ?? "访客",
            pr.replyMd,
            link,
          ),
          siteName,
        );
      })(),
    );
  }
}

/** 游客归组键：留邮箱 → 小写邮箱；未留邮箱 → 浏览器指纹 */
export function visitorKeyOf(email: string, fingerprint: string | null): string {
  const e = email.trim().toLowerCase();
  return e ? e : (fingerprint ?? "");
}

/* ============ 评论管理子页（评论/留言/回复统一视图） ============ */

export type ModerationFilter = "all" | "pending" | "deleted";

interface RawModerationRow {
  id: number;
  source: "comment" | "message";
  post_id: number | null;
  name: string;
  visitor_key: string | null;
  md: string;
  parent_id: number | null;
  reply_to_id: number | null;
  is_admin: number;
  approved: number;
  deleted_at: number | null;
  created_at: number;
  pending_badge: number;
}

/** 过滤条件（两表共用；all = 全部） */
function filterSql(filter: ModerationFilter): string {
  if (filter === "pending") return "approved = 0 AND deleted_at IS NULL";
  if (filter === "deleted") return "deleted_at IS NOT NULL";
  return "1 = 1";
}

/** 未审核徽标：条目未审核，且该 visitor_key 名下无任何已通过（未删除）条目。
    外层表起别名 c/m，子查询内以 c.visitor_key/m.visitor_key 关联（避免与内层表名混淆）。 */
function pendingBadgeExpr(alias: "c" | "m"): string {
  return `(approved = 0 AND visitor_key IS NOT NULL AND NOT EXISTS(` +
    `SELECT 1 FROM comments WHERE comments.visitor_key = ${alias}.visitor_key AND approved = 1 AND deleted_at IS NULL ` +
    `UNION ALL ` +
    `SELECT 1 FROM messages WHERE messages.visitor_key = ${alias}.visitor_key AND approved = 1 AND deleted_at IS NULL))`;
}

const UNION_SQL = (filter: ModerationFilter) => `
SELECT 'comment' AS source, c.id, c.post_id, c.name, c.visitor_key, c.md, c.parent_id, c.reply_to_id, c.is_admin, c.approved, c.deleted_at, c.created_at, ${pendingBadgeExpr("c")} AS pending_badge
FROM comments c WHERE ${filterSql(filter)}
UNION ALL
SELECT 'message' AS source, m.id, NULL AS post_id, m.name, m.visitor_key, m.md, m.parent_id, m.reply_to_id, m.is_admin, m.approved, m.deleted_at, m.created_at, ${pendingBadgeExpr("m")} AS pending_badge
FROM messages m WHERE ${filterSql(filter)}`;

export async function listModerationItems(
  db: D1Database,
  page: number,
  filter: ModerationFilter,
): Promise<{ items: ModerationItem[]; total: number }> {
  const totalRow = await queryOneOn<{ c: number }>(
    db,
    `SELECT COUNT(*) AS c FROM (${UNION_SQL(filter)})`,
    [],
  );
  const rows = await queryAllOn<RawModerationRow>(
    db,
    `SELECT * FROM (${UNION_SQL(filter)}) ORDER BY created_at DESC LIMIT ? OFFSET ?`,
    [PAGE_SIZE, (page - 1) * PAGE_SIZE],
  );
  if (rows.length === 0) return { items: [], total: totalRow?.c ?? 0 };

  // 补全：帖子标题（评论）、被回复者昵称（回复）
  const postIds = [...new Set(rows.map((r) => r.post_id).filter((p): p is number => p !== null))];
  const postTitleMap = new Map<number, string | null>();
  if (postIds.length > 0) {
    const placeholders = postIds.map(() => "?").join(", ");
    const posts = await queryAllOn<{ id: number; title: string | null }>(
      db,
      `SELECT id, title FROM posts WHERE id IN (${placeholders})`,
      postIds,
    );
    for (const p of posts) postTitleMap.set(p.id, p.title);
  }
  const replyToIds = [...new Set(rows.map((r) => r.reply_to_id).filter((r): r is number => r !== null))];
  const replyToNameMap = new Map<number, string>();
  if (replyToIds.length > 0) {
    const placeholders = replyToIds.map(() => "?").join(", ");
    const cTargets = await queryAllOn<{ id: number; name: string }>(
      db,
      `SELECT id, name FROM comments WHERE id IN (${placeholders})`,
      replyToIds,
    );
    const mTargets = await queryAllOn<{ id: number; name: string }>(
      db,
      `SELECT id, name FROM messages WHERE id IN (${placeholders})`,
      replyToIds,
    );
    for (const t of [...cTargets, ...mTargets]) replyToNameMap.set(t.id, t.name);
  }

  const items: ModerationItem[] = rows.map((r) => ({
    id: r.id,
    source: r.source,
    postId: r.post_id,
    postTitle: r.post_id !== null ? (postTitleMap.get(r.post_id) ?? null) : null,
    name: r.name,
    visitorKey: r.visitor_key,
    md: r.md,
    isReply: r.parent_id !== null,
    replyToName: r.reply_to_id !== null ? (replyToNameMap.get(r.reply_to_id) ?? null) : null,
    isAdmin: r.is_admin === 1,
    approved: r.approved === 1,
    deleted: r.deleted_at !== null,
    createdAt: toIso(r.created_at),
    pendingBadge: r.pending_badge === 1,
  }));
  return { items, total: totalRow?.c ?? 0 };
}
