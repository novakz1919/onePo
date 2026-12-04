-- 三期迁移（历史增量）：visitor_key 归组列 + robots_txt 设置键
-- ⚠️ 0001_init.sql 未含 visitor_key 列（最终基线不含三期列），本文件对全新库与既有库
-- 均补列：ALTER TABLE ADD COLUMN 在 SQLite 对已有表安全（全新库建表后加列亦成立），
-- 回填语句幂等（按当前值缺失才写），对既有库与全新库均安全。

ALTER TABLE comments ADD COLUMN visitor_key TEXT;
ALTER TABLE messages ADD COLUMN visitor_key TEXT;
ALTER TABLE notifications ADD COLUMN visitor_key TEXT;

-- 回填：留邮箱游客按小写邮箱归组；未留邮箱的旧数据无指纹可用，按 email_hash 归组
-- （旧数据无法区分，统一视为同一「未留邮箱」游客；新数据走浏览器指纹）。
UPDATE comments SET visitor_key = COALESCE(LOWER(email_plain), email_hash) WHERE visitor_key IS NULL;
UPDATE messages SET visitor_key = COALESCE(LOWER(email_plain), email_hash) WHERE visitor_key IS NULL;

-- robots.txt 自定义内容（空 = 用代码内置默认；无需种子，默认值在 lib/robots.ts）
INSERT INTO settings (key, value) VALUES ('robots_txt', '') ON CONFLICT(key) DO NOTHING;
