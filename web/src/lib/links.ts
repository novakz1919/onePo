// 友链数据组装：API 路由与 SSR 共用的单一实现（避免查询串三处复制分叉）。
// 排序契约：sort ASC, created_at ASC, id ASC。

import { queryAllOn } from "@/lib/db";
import { linkToJson, toBool } from "@/lib/json";
import { readSettingsMap } from "@/lib/settings";
import type { Link, LinkRow } from "@/lib/types";

export interface LinksData {
  links: Link[];
  linksFoot: string;
  /** 友链页开关（调用方决定停用时 404 或忽略） */
  linksOn: boolean;
}

export async function getLinksData(env: CloudflareEnv): Promise<LinksData> {
  const map = await readSettingsMap(env.DB);
  const rows = await queryAllOn<LinkRow>(
    env.DB,
    "SELECT * FROM links ORDER BY sort ASC, created_at ASC, id ASC",
    [],
  );
  return {
    links: rows.map(linkToJson),
    linksFoot: map.get("links_foot") ?? "",
    linksOn: toBool(map.get("links_on")),
  };
}
