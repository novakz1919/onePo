-- 限流表 + 查询索引（安全/性能改造）
-- rate_limits：固定窗口计数，bucket = "<action>:<client_ip>"；过期行由 cron 清理（7 天）。
-- 邮箱小写索引：审核查重（isApprovedEmail）按 LOWER(email_plain) 过滤。
-- notifications(post_id, created_at)：写接口 60s/24h 去重与帖子硬删清理。

CREATE TABLE rate_limits (
  bucket TEXT PRIMARY KEY,
  window_start INTEGER NOT NULL,
  count INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_comments_email_lower ON comments(LOWER(email_plain));
CREATE INDEX IF NOT EXISTS idx_messages_email_lower ON messages(LOWER(email_plain));
CREATE INDEX IF NOT EXISTS idx_notifications_post_created ON notifications(post_id, created_at);
DROP INDEX IF EXISTS idx_likes_post_anon;
