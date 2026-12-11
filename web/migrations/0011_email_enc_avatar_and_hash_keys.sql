-- 0011：游客邮箱加密列 + 不透明头像 id + 归组键去明文（SEC-003 / SEC-006）
--
-- 背景：
--  - SEC-006：email_plain 长期明文落库（任何一次 D1 备份/导出/越权读即造成不可逆 PII 泄露），
--    且白名单历史上依赖明文比对。即日起白名单只按 email_hash 判定，游客邮箱改存 AES-GCM 密文列
--    email_enc；存量明文行由 Cron 分批加密回填后置空 email_plain（custom-worker.ts 的
--    backfillEncryptedEmails，每轮限量）。
--  - SEC-003：公开接口曾下发 Gravatar md5（可离线反查邮箱）。即日起每行发放随机 avatar_id，
--    公开侧只出现 /avatar/<avatar_id>，邮箱哈希仅存在于服务端。
--
-- 安全性：只加列 + 回填随机 id + 归组键改指哈希；不删除任何行、不丢邮箱信息
-- （加密回填完成前明文仍在 email_plain，读取路径兼容两种形态）。

ALTER TABLE comments ADD COLUMN email_enc TEXT;
ALTER TABLE messages ADD COLUMN email_enc TEXT;
ALTER TABLE comments ADD COLUMN avatar_id TEXT;
ALTER TABLE messages ADD COLUMN avatar_id TEXT;

-- 存量行补随机不透明 id（不可逆、不含邮箱信息），并建唯一索引供 /avatar/<id> 索引查找
UPDATE comments SET avatar_id = lower(hex(randomblob(16))) WHERE avatar_id IS NULL;
UPDATE messages SET avatar_id = lower(hex(randomblob(16))) WHERE avatar_id IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_comments_avatar ON comments(avatar_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_messages_avatar ON messages(avatar_id);

-- 白名单改为按 email_hash 判定：补索引，避免公开写路径全表扫描
CREATE INDEX IF NOT EXISTS idx_comments_email_hash ON comments(email_hash);
CREATE INDEX IF NOT EXISTS idx_messages_email_hash ON messages(email_hash);

-- 归组键去明文（1/2）：通知表先按旧明文 visitor_key 映射到邮箱哈希
-- （必须早于评论/留言表改写，届时旧明文键还在）
UPDATE notifications SET visitor_key = COALESCE(
  (SELECT email_hash FROM comments WHERE comments.visitor_key = notifications.visitor_key LIMIT 1),
  (SELECT email_hash FROM messages WHERE messages.visitor_key = notifications.visitor_key LIMIT 1)
) WHERE visitor_key IS NOT NULL AND instr(visitor_key, '@') > 0;

-- 归组键去明文（2/2）：历史「小写邮箱明文」归组键改为同一邮箱的 email_hash
-- （旧指纹行不含 @，不受影响，保持只读展示）
UPDATE comments SET visitor_key = email_hash WHERE visitor_key IS NOT NULL AND instr(visitor_key, '@') > 0;
UPDATE messages SET visitor_key = email_hash WHERE visitor_key IS NOT NULL AND instr(visitor_key, '@') > 0;
