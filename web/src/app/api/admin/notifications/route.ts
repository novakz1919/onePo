// GET /api/admin/notifications?page=N（created_at DESC）
// pending：该游客名下尚无任何「已审核通过且未删除」条目时为 true（前端展示未审核标识；
// 该游客任意一条审核通过后，其通知不再展示未审核标识）。

import { getCloudflareContext } from "@opennextjs/cloudflare";
import type { NextRequest } from "next/server";

import { requireAdmin } from "@/lib/admin";
import { queryAllOn, queryOneOn } from "@/lib/db";
import { internalError, ok, PAGE_SIZE, pageFrom, paged } from "@/lib/http";
import { notificationToJson } from "@/lib/json";
import type { NotificationRow } from "@/lib/types";

export async function GET(request: NextRequest): Promise<Response> {
  const { env } = await getCloudflareContext();
  const denied = await requireAdmin(request);
  if (denied) return denied;
  try {
    const page = pageFrom(request.nextUrl.searchParams);
    const totalRow = await queryOneOn<{ c: number }>(env.DB, "SELECT COUNT(*) AS c FROM notifications", []);
    const rows = await queryAllOn<NotificationRow>(
      env.DB,
      "SELECT * FROM notifications ORDER BY created_at DESC LIMIT ? OFFSET ?",
      [PAGE_SIZE, (page - 1) * PAGE_SIZE],
    );
    // 未审核标识：visitor_key 名下无任何已通过（未删除）条目 → 该游客仍视为「新游客」
    const pendingMap = new Map<number, boolean>();
    if (rows.length > 0) {
      const pendingRows = await queryAllOn<{ id: number; pending: number }>(
        env.DB,
        `SELECT n.id, CASE WHEN n.visitor_key IS NOT NULL AND NOT EXISTS(
           SELECT 1 FROM comments WHERE comments.visitor_key = n.visitor_key AND approved = 1 AND deleted_at IS NULL
           UNION ALL
           SELECT 1 FROM messages WHERE messages.visitor_key = n.visitor_key AND approved = 1 AND deleted_at IS NULL
         ) THEN 1 ELSE 0 END AS pending
         FROM notifications n WHERE n.id IN (${rows.map(() => "?").join(", ")})`,
        rows.map((r) => r.id),
      );
      for (const r of pendingRows) pendingMap.set(r.id, r.pending === 1);
    }
    const items = rows.map((r) => notificationToJson({ ...r, pending: pendingMap.get(r.id) ? 1 : 0 }));
    return ok(paged(items, page, totalRow?.c ?? 0));
  } catch (err) {
    return internalError(err);
  }
}
