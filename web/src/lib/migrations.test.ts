// 迁移链回归测试：用 Node 内置 SQLite 顺序应用 web/migrations/*.sql，
// 断言全新环境一次建齐（0001 折叠后的最终 schema + 0003 增量 + 0004 限流表/索引）。
// 目的：防止 0001/0002 再次出现「重复 ADD COLUMN → 新环境迁移中止」的事故。

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { DatabaseSync } from "node:sqlite";

const migrationsDir = fileURLToPath(new URL("../../migrations/", import.meta.url));

/** 与 wrangler d1 migrations 的文件名顺序一致 */
const MIGRATION_FILES = [
  "0001_init.sql",
  "0002_approval_reply_mail.sql",
  "0003_reply_to.sql",
  "0004_rate_limit_and_indexes.sql",
  "0005_post_title.sql",
  "0006_owner_tag.sql",
  "0007_message_reply_to.sql",
  "0008_visitor_key_and_robots.sql",
  "0009_posts_feed_index.sql",
  "0010_email_verify.sql",
  "0011_email_enc_avatar_and_hash_keys.sql",
];

/** 按序应用迁移；upTo 给出时只应用到该文件（用于「先造历史数据，再验证增量迁移」） */
function loadDb(upTo?: string) {
  const db = new DatabaseSync(":memory:");
  for (const file of MIGRATION_FILES) {
    if (upTo && file > upTo) break;
    db.exec(readFileSync(migrationsDir + file, "utf8"));
  }
  return db;
}

function tableNames(db: ReturnType<typeof loadDb>): string[] {
  return (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]).map(
    (row) => row.name,
  );
}

function columnNames(db: ReturnType<typeof loadDb>, table: string): string[] {
  return (db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map((row) => row.name);
}

function indexNames(db: ReturnType<typeof loadDb>): string[] {
  return (db.prepare("SELECT name FROM sqlite_master WHERE type = 'index'").all() as { name: string }[]).map(
    (row) => row.name,
  );
}

test("迁移链按序应用成功（全新环境一次建齐）", () => {
  const db = loadDb();

  // 全部表存在（含 0004 的 rate_limits、0010 的 email_codes）
  for (const table of [
    "posts",
    "post_images",
    "comments",
    "messages",
    "likes",
    "notifications",
    "links",
    "settings",
    "rate_limits",
    "email_codes",
  ]) {
    assert.ok(tableNames(db).includes(table), `缺少表 ${table}`);
  }

  // 0001 折叠 + 0003 增量的关键列
  const comments = columnNames(db, "comments");
  for (const col of [
    "parent_id",
    "approved",
    "email_plain",
    "is_admin",
    "reply_to_id",
    "deleted_at",
    // 0011：密文邮箱列 + 不透明头像 id
    "email_enc",
    "avatar_id",
  ]) {
    assert.ok(comments.includes(col), `comments 缺少列 ${col}`);
  }
  const messages = columnNames(db, "messages");
  for (const col of ["parent_id", "approved", "email_plain", "is_admin", "reply_to_id", "email_enc", "avatar_id"]) {
    assert.ok(messages.includes(col), `messages 缺少列 ${col}`);
  }

  // 0008：visitor_key 归组列（评论/留言/通知）+ robots_txt 设置键
  for (const table of ["comments", "messages", "notifications"]) {
    const cols = columnNames(db, table);
    assert.ok(cols.includes("visitor_key"), `${table} 缺少列 visitor_key`);
  }
  const robotsTxt = db.prepare("SELECT value FROM settings WHERE key = 'robots_txt'").get() as {
    value: string;
  } | undefined;
  assert.equal(robotsTxt?.value, "");

  // 0005：可选标题列（NULL = 无标题），且存量行为 NULL
  const posts = columnNames(db, "posts");
  assert.ok(posts.includes("title"), "posts 缺少列 title");
  db.exec("INSERT INTO posts (md, pinned, created_at, updated_at) VALUES ('x', 0, 1, 1)");
  const inserted = db.prepare("SELECT title FROM posts").get() as { title: string | null };
  assert.equal(inserted.title, null);

  // 0002 的种子保留、0004 的新索引存在、冗余索引已删
  const theme = db.prepare("SELECT value FROM settings WHERE key = 'theme'").get() as { value: string } | undefined;
  assert.equal(theme?.value, "light");

  // 0006：站长标识默认「站长」（v10）
  const ownerTag = db.prepare("SELECT value FROM settings WHERE key = 'owner_tag'").get() as { value: string } | undefined;
  assert.equal(ownerTag?.value, "站长");

  const indexes = indexNames(db);
  for (const idx of [
    "idx_comments_post_appr",
    "idx_messages_parent",
    "idx_comments_email_lower",
    "idx_messages_email_lower",
    "idx_notifications_post_created",
    "idx_posts_feed",
    // 0011：不透明头像 id 唯一索引 + 白名单邮箱哈希索引
    "idx_comments_avatar",
    "idx_messages_avatar",
    "idx_comments_email_hash",
    "idx_messages_email_hash",
  ]) {
    assert.ok(indexes.includes(idx), `缺少索引 ${idx}`);
  }
  assert.ok(!indexes.includes("idx_likes_post_anon"), "0004 应已删除冗余索引 idx_likes_post_anon");

  // 限流表结构契约（bucket/window_start/count）
  const rateCols = columnNames(db, "rate_limits");
  assert.deepEqual(rateCols.sort(), ["bucket", "count", "window_start"]);

  // 0010：游客邮箱验证码表结构契约（不存明文验证码）+ 索引
  const codeCols = columnNames(db, "email_codes");
  assert.deepEqual(codeCols.sort(), ["attempts", "code_hash", "created_at", "email", "expires_at", "id"]);
  db.exec(
    "INSERT INTO email_codes (email, code_hash, expires_at, created_at) VALUES ('a@b.com', 'h', 2, 1)",
  );
  const insertedCode = db.prepare("SELECT attempts FROM email_codes").get() as { attempts: number };
  assert.equal(insertedCode.attempts, 0, "attempts 默认 0");
  for (const idx of ["idx_email_codes_email_created", "idx_email_codes_expires"]) {
    assert.ok(indexNames(db).includes(idx), `缺少索引 ${idx}`);
  }
});

test("0011 增量：存量行补不透明头像 id、归组键去明文、邮箱明文不丢（待 Cron 加密）", () => {
  const db = loadDb("0010_email_verify.sql");
  const HASH = "0123456789abcdef0123456789abcdef";
  const FINGERPRINT = "fedcba9876543210fedcba9876543210";
  db.exec(`
    INSERT INTO comments (post_id, name, email_hash, email_plain, visitor_key, md, created_at)
      VALUES (1, 'g', '${HASH}', 'Visitor@Example.com', 'visitor@example.com', 'hi', 1);
    INSERT INTO comments (post_id, name, email_hash, email_plain, visitor_key, md, created_at)
      VALUES (1, 'old', 'old-hash', NULL, '${FINGERPRINT}', 'hi', 1);
    INSERT INTO messages (name, email_hash, email_plain, visitor_key, md, created_at)
      VALUES ('g', '${HASH}', 'Visitor@Example.com', 'visitor@example.com', 'hi', 1);
    INSERT INTO notifications (type, post_id, actor_name, snippet, visitor_key, unread, created_at)
      VALUES ('comment', 1, 'g', 'hi', 'visitor@example.com', 1, 1);
    INSERT INTO notifications (type, post_id, actor_name, snippet, visitor_key, unread, created_at)
      VALUES ('comment', 1, 'old', 'hi', '${FINGERPRINT}', 1, 1);
  `);
  db.exec(readFileSync(migrationsDir + "0011_email_enc_avatar_and_hash_keys.sql", "utf8"));

  // 归组键：明文邮箱 → 邮箱哈希；历史指纹原样保留
  const commentKeys = db.prepare("SELECT visitor_key FROM comments ORDER BY id").all() as { visitor_key: string }[];
  assert.deepEqual(
    commentKeys.map((r) => r.visitor_key),
    [HASH, FINGERPRINT],
  );
  const messageKey = db.prepare("SELECT visitor_key FROM messages").get() as { visitor_key: string };
  assert.equal(messageKey.visitor_key, HASH);
  const notificationKeys = db.prepare("SELECT visitor_key FROM notifications ORDER BY id").all() as {
    visitor_key: string;
  }[];
  assert.deepEqual(
    notificationKeys.map((r) => r.visitor_key),
    [HASH, FINGERPRINT],
    "通知的归组键同步映射到哈希，指纹行不变",
  );

  // 不透明头像 id：全部补齐、32 位小写 hex、互不相同（唯一索引已建）
  const avatarIds = [
    ...(db.prepare("SELECT avatar_id FROM comments").all() as { avatar_id: string }[]),
    ...(db.prepare("SELECT avatar_id FROM messages").all() as { avatar_id: string }[]),
  ].map((r) => r.avatar_id);
  assert.equal(avatarIds.length, 3);
  for (const id of avatarIds) assert.match(id, /^[0-9a-f]{32}$/);
  assert.equal(new Set(avatarIds).size, 3, "随机 id 不应重复");

  // 邮箱明文未被删除（加密回填由 Cron 负责，迁移本身不丢数据）
  const plain = db.prepare("SELECT email_plain, email_enc FROM comments ORDER BY id").all() as {
    email_plain: string | null;
    email_enc: string | null;
  }[];
  assert.equal(plain[0].email_plain, "Visitor@Example.com");
  assert.equal(plain[0].email_enc, null, "迁移不做加密（WebCrypto 在 Cron 里）");
});
