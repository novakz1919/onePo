-- 二期迁移（历史增量）：审核 + 留言回复 + 邮箱明文 + 主题/邮箱设置
-- ⚠️ 0001_init.sql 已折叠全部二期列（全新环境以 0001 为最终基线）。
-- 本文件不再执行 ADD COLUMN：SQLite 遇重名列会直接报错，会导致全新环境/灾备恢复
-- 在 0002 中止。既有库在 d1_migrations 中已记录 0002，增量应用不会重复执行。
-- 仅保留可重放的数据回填、种子与索引语句，对既有库与全新库均安全。
UPDATE comments SET approved = 1;
UPDATE messages SET approved = 1;
INSERT INTO settings (key, value) VALUES ('theme', 'light') ON CONFLICT(key) DO NOTHING;
CREATE INDEX IF NOT EXISTS idx_comments_post_appr ON comments(post_id, approved, deleted_at);
CREATE INDEX IF NOT EXISTS idx_messages_parent ON messages(parent_id, approved, deleted_at);
CREATE INDEX IF NOT EXISTS idx_likes_post_anon ON likes(post_id, anon_id);
