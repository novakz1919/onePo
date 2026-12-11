-- 0007：留言回复增加直接回复目标（与评论区 reply_to_id 对齐）
-- parent_id 仍是所属顶级留言（平铺挂载）；reply_to_id 记录实际点击「回复」的那条留言，
-- 用于「回复 #N.M」标签展示与审核通过后通知被回复者。旧数据 reply_to_id 为 NULL（显示回退到顶级编号）。
ALTER TABLE messages ADD COLUMN reply_to_id INTEGER;
