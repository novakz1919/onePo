-- 单用户微博平台 · 初始 schema
-- 时间戳统一为 unix 毫秒整数；API 层转 ISO 字符串输出。
-- 长度 CHECK 约束：DB 层兜底（应用层 validate.ts 已限长；直写 D1/迁移脚本越界会被拒绝）。
-- 注意：SQLite 不支持 ALTER TABLE ADD CONSTRAINT，存量库无法补加，约束仅对全新环境生效。

CREATE TABLE posts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  md TEXT NOT NULL CHECK (LENGTH(md) <= 50000),
  pinned INTEGER NOT NULL DEFAULT 0,
  deleted_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX idx_posts_deleted ON posts(deleted_at);

CREATE TABLE post_images (
  post_id INTEGER NOT NULL,
  key TEXT NOT NULL,
  position INTEGER NOT NULL,
  PRIMARY KEY (post_id, key)
);

CREATE TABLE comments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  post_id INTEGER NOT NULL,
  parent_id INTEGER,
  name TEXT NOT NULL CHECK (LENGTH(name) BETWEEN 1 AND 50),
  email_hash TEXT NOT NULL,
  email_plain TEXT,
  website TEXT CHECK (website IS NULL OR LENGTH(website) <= 200),
  md TEXT NOT NULL CHECK (LENGTH(md) <= 10000),
  is_admin INTEGER NOT NULL DEFAULT 0,
  approved INTEGER NOT NULL DEFAULT 0,
  deleted_at INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_comments_post ON comments(post_id, deleted_at);
CREATE INDEX idx_comments_post_appr ON comments(post_id, approved, deleted_at);

CREATE TABLE messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL CHECK (LENGTH(name) BETWEEN 1 AND 50),
  email_hash TEXT NOT NULL,
  email_plain TEXT,
  website TEXT CHECK (website IS NULL OR LENGTH(website) <= 200),
  md TEXT NOT NULL CHECK (LENGTH(md) <= 10000),
  parent_id INTEGER,
  is_admin INTEGER NOT NULL DEFAULT 0,
  approved INTEGER NOT NULL DEFAULT 0,
  deleted_at INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_messages_parent ON messages(parent_id, approved, deleted_at);

CREATE TABLE likes (
  post_id INTEGER NOT NULL,
  anon_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (post_id, anon_id)
);

CREATE TABLE notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  type TEXT NOT NULL,
  post_id INTEGER NOT NULL,
  actor_name TEXT,
  snippet TEXT,
  unread INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_notifications_unread ON notifications(unread);

CREATE TABLE links (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL CHECK (LENGTH(name) <= 100),
  url TEXT NOT NULL CHECK (LENGTH(url) <= 500),
  avatar TEXT CHECK (avatar IS NULL OR LENGTH(avatar) <= 500),
  sort INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);

CREATE TABLE settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

INSERT INTO settings (key, value) VALUES
  ('site_name', ''),
  ('site_desc', ''),
  ('owner_name', '站长'),
  ('links_on', '1'),
  ('guestbook_on', '1'),
  ('about_on', '1'),
  ('about_md', ''),
  ('links_foot', ''),
  ('guestbook_intro', ''),
  ('logo_version', '0'),
  ('theme', 'light'),
  ('smtp_host', ''),
  ('smtp_port', '465'),
  ('smtp_user', ''),
  ('smtp_pass', ''),
  ('notify_email', '');
