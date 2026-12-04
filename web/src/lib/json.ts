// 行 → JSON 转换：unix 毫秒整数 → ISO 字符串；0/1 → boolean。

import { avatarUrl, emailToHash } from "@/lib/gravatar";
import type { Comment, CommentRow, Link, LinkRow, Message, MessageRow, Notification, NotificationRow, Post, PostRow } from "@/lib/types";

/** unix 毫秒 → ISO 8601 字符串 */
export function toIso(ms: number): string {
  return new Date(ms).toISOString();
}

/** D1 整数 0/1 → boolean */
export function toBool(value: unknown): boolean {
  return value === 1 || value === "1" || value === true;
}

export function postToJson(
  row: PostRow,
  extra: { images: string[]; likes: number; comments: number; liked: boolean },
): Post {
  return {
    id: row.id,
    title: row.title ?? "",
    md: row.md,
    pinned: toBool(row.pinned),
    deletedAt: row.deleted_at === null ? null : toIso(row.deleted_at),
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
    images: extra.images,
    likes: extra.likes,
    comments: extra.comments,
    liked: extra.liked,
  };
}

export function commentToJson(row: CommentRow, replies: Comment[]): Comment {
  return {
    id: row.id,
    postId: row.post_id,
    parentId: row.parent_id,
    replyToId: row.reply_to_id ?? null,
    name: row.name,
    avatarUrl: avatarUrl(row.email_hash || emailToHash(row.name)),
    website: row.website ?? null,
    md: row.md,
    isAdmin: toBool(row.is_admin),
    approved: toBool(row.approved),
    deletedAt: row.deleted_at === null ? null : toIso(row.deleted_at),
    createdAt: toIso(row.created_at),
    replies,
  };
}

export function messageToJson(row: MessageRow, replies: Message[] = []): Message {
  return {
    id: row.id,
    name: row.name,
    avatarUrl: avatarUrl(row.email_hash || emailToHash(row.name)),
    website: row.website ?? null,
    md: row.md,
    parentId: row.parent_id,
    replyToId: row.reply_to_id ?? null,
    isAdmin: toBool(row.is_admin),
    approved: toBool(row.approved),
    deletedAt: row.deleted_at === null ? null : toIso(row.deleted_at),
    createdAt: toIso(row.created_at),
    replies,
  };
}

export function notificationToJson(row: NotificationRow & { pending?: number }): Notification {
  return {
    id: row.id,
    type: row.type as Notification["type"],
    postId: row.post_id,
    actorName: row.actor_name,
    snippet: row.snippet,
    unread: toBool(row.unread),
    createdAt: toIso(row.created_at),
    pending: row.pending === 1,
  };
}

export function linkToJson(row: LinkRow): Link {
  return {
    id: row.id,
    name: row.name,
    url: row.url,
    avatar: row.avatar,
  };
}
