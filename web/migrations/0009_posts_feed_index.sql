-- 首页/管理列表查询 ORDER BY pinned DESC, created_at DESC 的复合索引。
-- 部分索引：只覆盖未软删行（与查询 WHERE deleted_at IS NULL 精确匹配），
-- 帖子量增长后避免列表排序走全表扫；IF NOT EXISTS 对全新/存量库均安全。
CREATE INDEX IF NOT EXISTS idx_posts_feed ON posts(pinned, created_at) WHERE deleted_at IS NULL;
