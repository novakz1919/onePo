// 评论写入与分页组装：一级评论分页 + 各自 replies（一层平铺），均最新在前。
// 公开视角只含 approved=1；管理视角 includeUnapproved=true 含未审核。

import { executeOn, nowMs, queryAllOn, queryOneOn } from "@/lib/db";
import { newAvatarId } from "@/lib/gravatar";
import { PAGE_SIZE } from "@/lib/http";
import { commentToJson } from "@/lib/json";
import { isApprovedVisitor } from "@/lib/moderation";
import type { Comment, CommentRow } from "@/lib/types";

export interface InsertCommentInput {
  postId: number;
  /** 所属顶级评论 id（回复挂树；顶级评论为 null） */
  parentId: number | null;
  /** 直接回复目标评论 id（实际点击「回复」的那条，用于「回复 #N.M」标签） */
  replyToId: number | null;
  name: string;
  emailHash: string;
  /** 邮箱密文（SEC-006；见 lib/email-store.ts 的 emailColumnsFor） */
  emailEnc: string | null;
  /** 历史明文列：仅在无法加密时写入（新数据恒 null） */
  emailPlain: string | null;
  /**
   * 邮箱所有权是否已由服务端验证（签名 Cookie 与提交邮箱一致，见 lib/visitor-verify.ts）。
   * 只有 true 时才可能自动审核通过——这是 SEC-001 的核心约束：不可验证的自填邮箱不能当身份用。
   */
  emailVerified: boolean;
  website: string | null;
  md: string;
  isAdmin: boolean;
}

export async function insertComment(db: D1Database, input: InsertCommentInput): Promise<CommentRow> {
  // 审核规则：站长自动通过；游客仅在「邮箱所有权已验证」且该邮箱名下曾有过已审核内容时自动通过；否则待审核
  let approved = 0;
  if (input.isAdmin) {
    approved = 1;
  } else if (input.emailVerified) {
    // 白名单只按邮箱哈希判定（SEC-006）：不再依赖明文比对
    approved = (await isApprovedVisitor(db, input.emailHash)) ? 1 : 0;
  }
  // RETURNING *：写入与回查同一条语句（D1 原子执行），消除「已提交但回查失败」的重试重复提交窗口。
  // 驱动兼容：D1 把带 RETURNING 的写语句交给 .first() 时可能不回传行（写语句被当作非查询），
  // 因此用写路径 .run() 执行，优先取 res.results[0]；仅当驱动未回传结果时按 last_row_id 回查兜底。
  const res = await executeOn(
    db,
    "INSERT INTO comments (post_id, parent_id, reply_to_id, name, email_hash, email_enc, email_plain, visitor_key, avatar_id, website, md, is_admin, approved, deleted_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?) RETURNING *",
    [
      input.postId,
      input.parentId,
      input.replyToId,
      input.name,
      input.emailHash,
      input.emailEnc,
      input.emailPlain,
      // 归组键：游客 = 邮箱哈希（不含明文）；站长行不参与游客归组
      input.isAdmin ? null : input.emailHash || null,
      newAvatarId(),
      input.website,
      input.md,
      input.isAdmin ? 1 : 0,
      approved,
      nowMs(),
    ],
  );
  const returned = (res.results?.[0] as CommentRow | undefined) ?? null;
  const row =
    returned ?? (await queryOneOn<CommentRow>(db, "SELECT * FROM comments WHERE id = ?", [res.meta.last_row_id]));
  if (!row) {
    // 两条路径都取不到行 = 写入未生效（D1 语句失败即回滚），客户端重试安全
    throw new Error("comment insert failed");
  }
  return row;
}

export interface CommentPageResult {
  comments: Comment[];
  total: number;
}

/**
 * 一级评论分页（parent_id IS NULL）+ 各自 replies。
 * includeDeleted：管理端含已软删条目；includeUnapproved：管理端含未审核条目。
 */
export async function loadCommentPage(
  db: D1Database,
  postId: number,
  page: number,
  includeDeleted: boolean,
  includeUnapproved: boolean,
): Promise<CommentPageResult> {
  const baseFilter = "post_id = ? AND parent_id IS NULL";
  const liveFilter = includeDeleted ? baseFilter : `${baseFilter} AND deleted_at IS NULL`;
  const parentFilter = includeUnapproved ? liveFilter : `${liveFilter} AND approved = 1`;
  const totalRow = await queryOneOn<{ c: number }>(db, `SELECT COUNT(*) AS c FROM comments WHERE ${parentFilter}`, [
    postId,
  ]);
  const total = totalRow?.c ?? 0;
  const parents = await queryAllOn<CommentRow>(
    db,
    `SELECT * FROM comments WHERE ${parentFilter} ORDER BY created_at ASC LIMIT ? OFFSET ?`,
    [postId, PAGE_SIZE, (page - 1) * PAGE_SIZE],
  );
  if (parents.length === 0) {
    return { comments: [], total };
  }
  const placeholders = parents.map(() => "?").join(", ");
  const replyLive = includeDeleted ? "" : " AND deleted_at IS NULL";
  const replyApproved = includeUnapproved ? "" : " AND approved = 1";
  const replies = await queryAllOn<CommentRow>(
    db,
    `SELECT * FROM comments WHERE parent_id IN (${placeholders})${replyLive}${replyApproved} ORDER BY created_at ASC`,
    parents.map((parent) => parent.id),
  );
  const replyMap = new Map<number, Comment[]>();
  for (const reply of replies) {
    if (reply.parent_id === null) continue;
    const list = replyMap.get(reply.parent_id) ?? [];
    list.push(commentToJson(reply, []));
    replyMap.set(reply.parent_id, list);
  }
  const comments = parents.map((parent) => commentToJson(parent, replyMap.get(parent.id) ?? []));
  return { comments, total };
}

/** 取单条评论（管理端任意状态；用于审核/软删校验与通知取邮箱） */
export async function getCommentRow(db: D1Database, id: number): Promise<CommentRow | null> {
  return queryOneOn<CommentRow>(db, "SELECT * FROM comments WHERE id = ?", [id]);
}
