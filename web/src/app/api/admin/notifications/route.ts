// GET /api/admin/notifications?page=N（created_at DESC）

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
    return ok(paged(rows.map(notificationToJson), page, totalRow?.c ?? 0));
  } catch (err) {
    return internalError(err);
  }
}
