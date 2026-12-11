-- 游客邮箱所有权验证（SEC-001 整改）：一次性验证码表。
-- 语义：email = 归一化（trim + 小写）邮箱；code_hash = HMAC-SHA256(服务端密钥, `email_code:<email>:<code>`)，
-- 库内不存明文验证码（泄露也无法直接取用）；attempts 为错误尝试次数，达到上限即作废；
-- 同一邮箱只保留一条（重发时先删旧行）；过期行由 Cron 每小时顺带清理。

CREATE TABLE IF NOT EXISTS email_codes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL,
  code_hash TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);

-- 取最新验证码（校验）与统计 1 小时内发送次数（频率上限）
CREATE INDEX IF NOT EXISTS idx_email_codes_email_created ON email_codes(email, created_at);

-- 过期验证码清理（Cron 扫描）
CREATE INDEX IF NOT EXISTS idx_email_codes_expires ON email_codes(expires_at);
