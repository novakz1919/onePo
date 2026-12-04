// 行 → JSON 转换单测：字段映射、unix 毫秒 → ISO、0/1 → boolean、gravatar URL。

import assert from "node:assert/strict";
import { test } from "node:test";

import { emailToHash } from "@/lib/gravatar";
import {
  commentToJson,
  linkToJson,
  messageToJson,
  notificationToJson,
  postToJson,
  toBool,
  toIso,
} from "@/lib/json";
import type { Comment, CommentRow, LinkRow, MessageRow, NotificationRow, PostRow } from "@/lib/types";

const CREATED = Date.UTC(2024, 0, 2, 3, 4, 5);
const CREATED_ISO = "2024-01-02T03:04:05.000Z";
const DELETED = Date.UTC(2024, 5, 6, 7, 8, 9);
const DELETED_ISO = "2024-06-06T07:08:09.000Z";

test("toIso: unix 毫秒转 ISO 8601", () => {
  assert.equal(toIso(0), "1970-01-01T00:00:00.000Z");
  assert.equal(toIso(CREATED), CREATED_ISO);
});

test("toBool: 1/'1'/true 为 true，其余为 false", () => {
  assert.equal(toBool(1), true);
  assert.equal(toBool("1"), true);
  assert.equal(toBool(true), true);
  assert.equal(toBool(0), false);
  assert.equal(toBool("0"), false);
  assert.equal(toBool(false), false);
  assert.equal(toBool(null), false);
  assert.equal(toBool(undefined), false);
});

function makePostRow(overrides: Partial<PostRow> = {}): PostRow {
  return {
    id: 7,
    title: null,
    md: "# hi",
    pinned: 1,
    deleted_at: null,
    created_at: CREATED,
    updated_at: CREATED,
    ...overrides,
  };
}

test("postToJson: 字段映射 + extra 透传", () => {
  const extra = { images: ["a.png", "b.png"], likes: 3, comments: 2, liked: true };
  assert.deepEqual(postToJson(makePostRow(), extra), {
    id: 7,
    title: "",
    md: "# hi",
    pinned: true,
    deletedAt: null,
    createdAt: CREATED_ISO,
    updatedAt: CREATED_ISO,
    images: ["a.png", "b.png"],
    likes: 3,
    comments: 2,
    liked: true,
  });
});

test("postToJson: 标题原样透传（NULL → 空串 = 无标题）", () => {
  const extra = { images: [], likes: 0, comments: 0, liked: false };
  assert.equal(postToJson(makePostRow({ title: "周末进山走了走" }), extra).title, "周末进山走了走");
  assert.equal(postToJson(makePostRow({ title: null }), extra).title, "");
});

test("postToJson: deleted_at 非空转 ISO、pinned 0 → false", () => {
  const post = postToJson(makePostRow({ pinned: 0, deleted_at: DELETED }), {
    images: [],
    likes: 0,
    comments: 0,
    liked: false,
  });
  assert.equal(post.pinned, false);
  assert.equal(post.deletedAt, DELETED_ISO);
});

function makeCommentRow(overrides: Partial<CommentRow> = {}): CommentRow {
  return {
    id: 11,
    post_id: 7,
    parent_id: null,
    reply_to_id: null,
    name: "alice",
    email_hash: "hash-from-email",
    email_plain: "alice@example.com",
    visitor_key: "alice@example.com",
    website: null,
    md: "hello",
    is_admin: 0,
    approved: 1,
    deleted_at: null,
    created_at: CREATED,
    ...overrides,
  };
}

test("commentToJson: 字段映射 + avatarUrl 指向 gravatar + 不泄漏邮箱", () => {
  const out = commentToJson(makeCommentRow(), []);
  assert.deepEqual(out, {
    id: 11,
    postId: 7,
    parentId: null,
    replyToId: null,
    name: "alice",
    avatarUrl: "https://www.gravatar.com/avatar/hash-from-email?d=identicon&s=96",
    website: null,
    md: "hello",
    isAdmin: false,
    approved: true,
    deletedAt: null,
    createdAt: CREATED_ISO,
    replies: [],
  });
  assert.equal("email" in out, false);
  assert.equal("email_plain" in out, false);
});

test("commentToJson: 空 email_hash 回退 md5(name)，website 原样、replyToId/deletedAt 生效", () => {
  const out = commentToJson(
    makeCommentRow({ email_hash: "", website: "https://a.com", reply_to_id: 5, deleted_at: DELETED }),
    [],
  );
  assert.equal(out.avatarUrl, `https://www.gravatar.com/avatar/${emailToHash("alice")}?d=identicon&s=96`);
  assert.equal(out.website, "https://a.com");
  assert.equal(out.replyToId, 5);
  assert.equal(out.deletedAt, DELETED_ISO);
});

test("commentToJson: replies 数组原样透传（同一引用）", () => {
  const reply: Comment = {
    id: 12,
    postId: 7,
    parentId: 11,
    replyToId: 11,
    name: "bob",
    avatarUrl: "https://www.gravatar.com/avatar/x?d=identicon&s=96",
    website: null,
    md: "re",
    isAdmin: false,
    approved: true,
    deletedAt: null,
    createdAt: CREATED_ISO,
    replies: [],
  };
  const replies = [reply];
  const out = commentToJson(makeCommentRow(), replies);
  assert.equal(out.replies, replies);
  assert.deepEqual(out.replies, [reply]);
});

function makeMessageRow(overrides: Partial<MessageRow> = {}): MessageRow {
  return {
    id: 21,
    name: "bob",
    email_hash: "msg-hash",
    email_plain: null,
    visitor_key: null,
    website: "https://bob.example",
    md: "hi",
    parent_id: null,
    reply_to_id: null,
    is_admin: 1,
    approved: 0,
    deleted_at: null,
    created_at: CREATED,
    ...overrides,
  };
}

test("messageToJson: 字段映射 + avatarUrl + 默认 replies 为空数组", () => {
  assert.deepEqual(messageToJson(makeMessageRow()), {
    id: 21,
    name: "bob",
    avatarUrl: "https://www.gravatar.com/avatar/msg-hash?d=identicon&s=96",
    website: "https://bob.example",
    md: "hi",
    parentId: null,
    replyToId: null,
    isAdmin: true,
    approved: false,
    deletedAt: null,
    createdAt: CREATED_ISO,
    replies: [],
  });
});

test("messageToJson: 空 email_hash 回退 md5(name)、网站 null、replies 透传", () => {
  const replies = [messageToJson(makeMessageRow({ id: 22 }))];
  const out = messageToJson(makeMessageRow({ email_hash: "", website: null }), replies);
  assert.equal(out.avatarUrl, `https://www.gravatar.com/avatar/${emailToHash("bob")}?d=identicon&s=96`);
  assert.equal(out.website, null);
  assert.equal(out.replies, replies);
});

test("messageToJson: replyToId/deletedAt 生效（回复目标标签引用）", () => {
  const out = messageToJson(makeMessageRow({ reply_to_id: 21, deleted_at: DELETED }));
  assert.equal(out.replyToId, 21);
  assert.equal(out.deletedAt, DELETED_ISO);
});

function makeNotificationRow(overrides: Partial<NotificationRow> = {}): NotificationRow {
  return {
    id: 31,
    type: "reply",
    post_id: 7,
    actor_name: "alice",
    snippet: "好文",
    visitor_key: "alice@example.com",
    unread: 1,
    created_at: CREATED,
    ...overrides,
  };
}

test("notificationToJson: 字段映射 + unread 0/1 → boolean + 时间 ISO", () => {
  assert.deepEqual(notificationToJson(makeNotificationRow()), {
    id: 31,
    type: "reply",
    postId: 7,
    actorName: "alice",
    snippet: "好文",
    unread: true,
    createdAt: CREATED_ISO,
    pending: false,
  });
  const read = notificationToJson(makeNotificationRow({ unread: 0, actor_name: null, snippet: null }));
  assert.equal(read.unread, false);
  assert.equal(read.actorName, null);
  assert.equal(read.snippet, null);
});

function makeLinkRow(overrides: Partial<LinkRow> = {}): LinkRow {
  return {
    id: 41,
    name: "友链",
    url: "https://a.com",
    avatar: "https://a.com/a.png",
    sort: 2,
    created_at: CREATED,
    ...overrides,
  };
}

test("linkToJson: 仅暴露 id/name/url/avatar（不透出 sort/created_at）", () => {
  assert.deepEqual(linkToJson(makeLinkRow()), {
    id: 41,
    name: "友链",
    url: "https://a.com",
    avatar: "https://a.com/a.png",
  });
  assert.deepEqual(linkToJson(makeLinkRow({ avatar: null })), {
    id: 41,
    name: "友链",
    url: "https://a.com",
    avatar: null,
  });
});
