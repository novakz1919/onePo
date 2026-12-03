-- 站长标识（v10）：站长的评论/回复在名称后显示这个文字（设置页可改）。
-- settings 为 key/value 表：新键幂等播种，存量库不丢数据；getSettings 另有 "站长" 兜底。
INSERT INTO settings (key, value) VALUES ('owner_tag', '站长') ON CONFLICT(key) DO NOTHING;
