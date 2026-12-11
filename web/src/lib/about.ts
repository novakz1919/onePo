// 关于页数据组装：API 路由与 SSR 共用的单一实现（统计口径见各注释）。

import { queryOneOn } from "@/lib/db";
import { toBool } from "@/lib/json";
import { readSettingsMap } from "@/lib/settings";

export interface AboutData {
  aboutMd: string;
  totalLikes: number;
  totalPosts: number;
  totalComments: number;
  /** 关于页开关（调用方决定停用时 404 或 null） */
  aboutOn: boolean;
}

export async function getAboutData(env: CloudflareEnv): Promise<AboutData> {
  const map = await readSettingsMap(env.DB);
  // 无感优化：三条 COUNT 合并为一条查询（likes 无删除列，按全表计）
  const stats = await queryOneOn<{ likes: number; posts: number; comments: number }>(
    env.DB,
    "SELECT (SELECT COUNT(*) FROM likes) AS likes, " +
      "(SELECT COUNT(*) FROM posts WHERE deleted_at IS NULL) AS posts, " +
      "(SELECT COUNT(*) FROM comments c WHERE c.deleted_at IS NULL AND c.approved = 1 AND " +
      "(c.parent_id IS NULL OR NOT EXISTS (SELECT 1 FROM comments pc WHERE pc.id = c.parent_id " +
      "AND (pc.deleted_at IS NOT NULL OR pc.approved = 0)))) AS comments",
    [],
  );
  return {
    aboutMd: map.get("about_md") ?? "",
    totalLikes: stats?.likes ?? 0,
    totalPosts: stats?.posts ?? 0,
    totalComments: stats?.comments ?? 0,
    aboutOn: toBool(map.get("about_on")),
  };
}
