// GET /api/admin/moderation?page=N&filter=all|pending|deleted
// 评论管理子页数据源：评论 + 留言 + 回复统一列表（含软删；最新在前）。
// visitor_key（邮箱或指纹）仅管理端可见；未审核徽标=条目未审核且该游客名下无任何已通过条目。

import { getCloudflareContext } from "@opennextjs/cloudflare";
import type { NextRequest } from "next/server";

import { requireAdmin } from "@/lib/admin";
import { internalError, ok, pageFrom, paged } from "@/lib/http";
import { listModerationItems, type ModerationFilter } from "@/lib/moderation";

const FILTERS: ModerationFilter[] = ["all", "pending", "deleted"];

export async function GET(request: NextRequest): Promise<Response> {
  const { env } = await getCloudflareContext();
  const denied = await requireAdmin(request);
  if (denied) return denied;
  try {
    const filterParam = request.nextUrl.searchParams.get("filter");
    const filter: ModerationFilter = FILTERS.includes(filterParam as ModerationFilter)
      ? (filterParam as ModerationFilter)
      : "all";
    const page = pageFrom(request.nextUrl.searchParams);
    const { items, total } = await listModerationItems(env.DB, page, filter);
    return ok(paged(items, page, total));
  } catch (err) {
    return internalError(err);
  }
}
