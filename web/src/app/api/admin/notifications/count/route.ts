// GET /api/admin/notifications/count → { unread: number }

import { getCloudflareContext } from "@opennextjs/cloudflare";
import type { NextRequest } from "next/server";

import { requireAdmin } from "@/lib/admin";
import { queryOneOn } from "@/lib/db";
import { internalError, ok } from "@/lib/http";

export async function GET(request: NextRequest): Promise<Response> {
  const { env } = await getCloudflareContext();
  const denied = await requireAdmin(request);
  if (denied) return denied;
  try {
    const row = await queryOneOn<{ c: number }>(env.DB, "SELECT COUNT(*) AS c FROM notifications WHERE unread = 1", []);
    return ok({ unread: row?.c ?? 0 });
  } catch (err) {
    return internalError(err);
  }
}
