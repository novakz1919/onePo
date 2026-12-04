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
];

function loadDb() {
  const db = new DatabaseSync(":memory:");
  for (const file of MIGRATION_FILES) {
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

  // 全部表存在（含 0004 的 rate_limits）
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
  ]) {
    assert.ok(tableNames(db).includes(table), `缺少表 ${table}`);
  }

  // 0001 折叠 + 0003 增量的关键列
  const comments = columnNames(db, "comments");
  for (const col of ["parent_id", "approved", "email_plain", "is_admin", "reply_to_id", "deleted_at"]) {
    assert.ok(comments.includes(col), `comments 缺少列 ${col}`);
  }
  const messages = columnNames(db, "messages");
  for (const col of ["parent_id", "approved", "email_plain", "is_admin", "reply_to_id"]) {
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
  ]) {
    assert.ok(indexes.includes(idx), `缺少索引 ${idx}`);
  }
  assert.ok(!indexes.includes("idx_likes_post_anon"), "0004 应已删除冗余索引 idx_likes_post_anon");

  // 限流表结构契约（bucket/window_start/count）
  const rateCols = columnNames(db, "rate_limits");
  assert.deepEqual(rateCols.sort(), ["bucket", "count", "window_start"]);
});
