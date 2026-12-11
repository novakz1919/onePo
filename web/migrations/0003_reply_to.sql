-- 0003：评论回复增加直接回复目标（楼层引用序号）
-- parent_id 仍是所属顶级评论（树形挂载）；reply_to_id 记录实际点击「回复」的那条评论，
-- 用于「回复 #N.M」标签展示与通知。旧数据 reply_to_id 为 NULL（显示回退到顶级编号）。
ALTER TABLE comments ADD COLUMN reply_to_id INTEGER;
