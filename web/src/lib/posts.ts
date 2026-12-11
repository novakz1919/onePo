// 帖子查询与组装：行 → Post JSON（含图片 URL、点赞数、评论数、当前访客 liked 状态）。
// 性能（无感优化）：列表页的图片与 liked 状态走批量 IN 查询，2 条替代 2N 条。

import { queryAllOn, queryOneOn } from "@/lib/db";
import { PAGE_SIZE } from "@/lib/http";
import { postToJson } from "@/lib/json";
import type { Post, PostRow } from "@/lib/types";

export interface PostRowWithCounts extends PostRow {
  likes: number;
  comments: number;
}

// 评论数统计口径：
// 公开 = 已审核且未删除的评论（排除父评论已删或未审核的孤儿回复）；
// 管理 = 所有未删除评论（含未审核），同样排除孤儿。
function commentCountExpr(includeUnapproved: boolean): string {
  const approved = includeUnapproved ? " AND pc.deleted_at IS NOT NULL" : " AND (pc.deleted_at IS NOT NULL OR pc.approved = 0)";
  return (
    "(SELECT COUNT(*) FROM comments c WHERE c.post_id = p.id AND c.deleted_at IS NULL" +
    (includeUnapproved ? "" : " AND c.approved = 1") +
    " AND (c.parent_id IS NULL OR NOT EXISTS (SELECT 1 FROM comments pc WHERE pc.id = c.parent_id" +
    `${approved}` +
    "))) AS comments"
  );
}

function postSelect(includeUnapproved: boolean): string {
  return (
    "SELECT p.id, p.title, p.md, p.pinned, p.deleted_at, p.created_at, p.updated_at, " +
    "(SELECT COUNT(*) FROM likes l WHERE l.post_id = p.id) AS likes, " +
    `${commentCountExpr(includeUnapproved)} FROM posts p`
  );
}

export async function listPosts(
  db: D1Database,
  page: number,
  includeDeleted: boolean,
  includeUnapproved: boolean,
): Promise<{ rows: PostRowWithCounts[]; total: number }> {
  const where = includeDeleted ? "" : " WHERE p.deleted_at IS NULL";
  const totalRow = await queryOneOn<{ c: number }>(db, `SELECT COUNT(*) AS c FROM posts p${where}`, []);
  const rows = await queryAllOn<PostRowWithCounts>(
    db,
    `${postSelect(includeUnapproved)}${where} ORDER BY p.pinned DESC, p.created_at DESC LIMIT ? OFFSET ?`,
    [PAGE_SIZE, (page - 1) * PAGE_SIZE],
  );
  return { rows, total: totalRow?.c ?? 0 };
}

export async function getPostRow(
  db: D1Database,
  id: number,
  includeDeleted: boolean,
  includeUnapproved: boolean,
): Promise<PostRowWithCounts | null> {
  const where = includeDeleted ? " WHERE p.id = ?" : " WHERE p.id = ? AND p.deleted_at IS NULL";
  return queryOneOn<PostRowWithCounts>(db, `${postSelect(includeUnapproved)}${where}`, [id]);
}

/** 帖子图片 key 列表（按 position 升序） */
export async function loadPostImages(db: D1Database, postId: number): Promise<string[]> {
  const rows = await queryAllOn<{ key: string }>(
    db,
    "SELECT key FROM post_images WHERE post_id = ? ORDER BY position ASC, key ASC",
    [postId],
  );
  return rows.map((row) => row.key);
}

export async function isLiked(db: D1Database, postId: number, anonId: string): Promise<boolean> {
  const row = await queryOneOn<{ x: number }>(
    db,
    "SELECT 1 AS x FROM likes WHERE post_id = ? AND anon_id = ?",
    [postId, anonId],
  );
  return row !== null;
}

/** 行 + 关联数据 → Post JSON */
export async function postToApi(db: D1Database, row: PostRowWithCounts, anonId: string | null): Promise<Post> {
  const images = await loadPostImages(db, row.id);
  const liked = anonId !== null && (await isLiked(db, row.id, anonId));
  return postToJson(row, {
    images: images.map((key) => `/img/${key}`),
    likes: row.likes,
    comments: row.comments,
    liked,
  });
}

/** 列表页批量组装：图片与 liked 各 1 条批量查询（替代 2N 条） */
export async function listPostsToApi(
  db: D1Database,
  page: number,
  includeDeleted: boolean,
  includeUnapproved: boolean,
  anonId: string | null,
): Promise<{ items: Post[]; total: number }> {
  const { rows, total } = await listPosts(db, page, includeDeleted, includeUnapproved);
  if (rows.length === 0) return { items: [], total };

  const placeholders = rows.map(() => "?").join(", ");
  const ids = rows.map((row) => row.id);

  const imageRows = await queryAllOn<{ post_id: number; key: string }>(
    db,
    `SELECT post_id, key FROM post_images WHERE post_id IN (${placeholders}) ORDER BY position ASC, key ASC`,
    ids,
  );
  const imageMap = new Map<number, string[]>();
  for (const img of imageRows) {
    const list = imageMap.get(img.post_id) ?? [];
    list.push(img.key);
    imageMap.set(img.post_id, list);
  }

  let likedIds = new Set<number>();
  if (anonId !== null) {
    const likedRows = await queryAllOn<{ post_id: number }>(
      db,
      `SELECT post_id FROM likes WHERE post_id IN (${placeholders}) AND anon_id = ?`,
      [...ids, anonId],
    );
    likedIds = new Set(likedRows.map((row) => row.post_id));
  }

  const items = rows.map((row) =>
    postToJson(row, {
      images: (imageMap.get(row.id) ?? []).map((key) => `/img/${key}`),
      likes: row.likes,
      comments: row.comments,
      liked: likedIds.has(row.id),
    }),
  );
  return { items, total };
}
