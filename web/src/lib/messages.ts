// 留言查询与写入：顶级留言分页 + 各自站长回复（一层平铺），最新在前。
// 公开视角只含 approved=1；管理视角 includeUnapproved=true 含未审核。

import { executeOn, nowMs, queryAllOn, queryOneOn } from "@/lib/db";
import { newAvatarId } from "@/lib/gravatar";
import { PAGE_SIZE } from "@/lib/http";
import { messageToJson } from "@/lib/json";
import { isApprovedVisitor } from "@/lib/moderation";
import type { Message, MessageRow } from "@/lib/types";

export interface InsertMessageInput {
  name: string;
  emailHash: string;
  /** 邮箱密文（SEC-006；见 lib/email-store.ts 的 emailColumnsFor） */
  emailEnc: string | null;
  /** 历史明文列：仅在无法加密时写入（新数据恒 null） */
  emailPlain: string | null;
  /**
   * 邮箱所有权是否已由服务端验证（签名 Cookie 与提交邮箱一致，见 lib/visitor-verify.ts）。
   * 只有 true 时才可能自动审核通过——这是 SEC-001 的核心约束。
   */
  emailVerified: boolean;
  website: string | null;
  md: string;
  /** 站长回复时指向顶级留言 id；游客留言为 null */
  parentId: number | null;
  /** 直接回复目标留言 id（实际点击「回复」的那条，用于「回复 #N.M」标签与通知；顶级留言为 null） */
  replyToId: number | null;
  isAdmin: boolean;
}

export async function insertMessage(db: D1Database, input: InsertMessageInput): Promise<MessageRow> {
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
    "INSERT INTO messages (name, email_hash, email_enc, email_plain, visitor_key, avatar_id, website, md, parent_id, reply_to_id, is_admin, approved, deleted_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?) RETURNING *",
    [
      input.name,
      input.emailHash,
      input.emailEnc,
      input.emailPlain,
      // 归组键：游客 = 邮箱哈希（不含明文）；站长行不参与游客归组
      input.isAdmin ? null : input.emailHash || null,
      newAvatarId(),
      input.website,
      input.md,
      input.parentId,
      input.replyToId,
      input.isAdmin ? 1 : 0,
      approved,
      nowMs(),
    ],
  );
  const returned = (res.results?.[0] as MessageRow | undefined) ?? null;
  const row =
    returned ?? (await queryOneOn<MessageRow>(db, "SELECT * FROM messages WHERE id = ?", [res.meta.last_row_id]));
  if (!row) {
    // 两条路径都取不到行 = 写入未生效（D1 语句失败即回滚），客户端重试安全
    throw new Error("message insert failed");
  }
  return row;
}

/** 顶级留言分页（parent_id IS NULL）+ 各自回复（parent_id 指向顶级留言） */
export async function listMessagesPage(
  db: D1Database,
  page: number,
  includeUnapproved: boolean,
  includeDeleted = false,
): Promise<{ rows: MessageRow[]; replies: Map<number, Message[]>; total: number }> {
  const live = includeDeleted ? "parent_id IS NULL" : "parent_id IS NULL AND deleted_at IS NULL";
  const filter = includeUnapproved ? live : `${live} AND approved = 1`;
  const totalRow = await queryOneOn<{ c: number }>(db, `SELECT COUNT(*) AS c FROM messages WHERE ${filter}`, []);
  const rows = await queryAllOn<MessageRow>(
    db,
    `SELECT * FROM messages WHERE ${filter} ORDER BY created_at ASC LIMIT ? OFFSET ?`,
    [PAGE_SIZE, (page - 1) * PAGE_SIZE],
  );
  const replies = new Map<number, Message[]>();
  if (rows.length > 0) {
    const placeholders = rows.map(() => "?").join(", ");
    const replyLive = includeDeleted ? "" : " AND deleted_at IS NULL";
    const replyApproved = includeUnapproved ? "" : " AND approved = 1";
    const replyRows = await queryAllOn<MessageRow>(
      db,
      `SELECT * FROM messages WHERE parent_id IN (${placeholders})${replyLive}${replyApproved} ORDER BY created_at ASC`,
      rows.map((row) => row.id),
    );
    for (const reply of replyRows) {
      if (reply.parent_id === null) continue;
      const list = replies.get(reply.parent_id) ?? [];
      list.push(messageToJson(reply, []));
      replies.set(reply.parent_id, list);
    }
  }
  return { rows, replies, total: totalRow?.c ?? 0 };
}

/** 组装分页响应 items：顶级留言 + 各自 replies */
export function messagesToApi(rows: MessageRow[], replies: Map<number, Message[]>): Message[] {
  return rows.map((row) => messageToJson(row, replies.get(row.id) ?? []));
}

/** 取单条留言（管理端任意状态；用于审核/软删校验与通知取邮箱） */
export async function getMessageRow(db: D1Database, id: number): Promise<MessageRow | null> {
  return queryOneOn<MessageRow>(db, "SELECT * FROM messages WHERE id = ?", [id]);
}

export interface MessageReplyTarget {
  /** 实际点击「回复」的那条留言（未软删；公开视角另要求已审核） */
  target: MessageRow;
  /** 回复挂载的顶级留言 id（目标本身是顶级留言时为自身 id） */
  topParentId: number;
}

/**
 * 解析回复目标：存在且未软删；requireApproved=true 时仅已审核（公开视角）。
 * 回复一律挂到目标所属的顶级留言下（平铺结构不变）。
 */
export async function resolveMessageReplyTarget(
  db: D1Database,
  targetId: number,
  requireApproved: boolean,
): Promise<MessageReplyTarget | null> {
  const row = await queryOneOn<MessageRow>(
    db,
    `SELECT * FROM messages WHERE id = ? AND deleted_at IS NULL${requireApproved ? " AND approved = 1" : ""}`,
    [targetId],
  );
  if (!row) return null;
  return { target: row, topParentId: row.parent_id ?? row.id };
}
