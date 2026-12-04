-- 帖子可选标题（v5）：NULL = 无标题，时间线照旧展示全文；
-- 有标题时时间线只展示「标题 + 约 3 行完整句摘要 + 阅读全文」，点标题进详情看全文。
ALTER TABLE posts ADD COLUMN title TEXT;
