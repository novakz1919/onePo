// POST /api/admin/notifications/read → { ok: true }（全部 unread=0）

import { getCloudflareContext } from "@opennextjs/cloudflare";
import type { NextRequest } from "next/server";

import { requireAdmin } from "@/lib/admin";
import { executeOn } from "@/lib/db";
import { internalError, ok } from "@/lib/http";

export async function POST(request: NextRequest): Promise<Response> {
  const { env } = await getCloudflareContext();
  const denied = await requireAdmin(request);
  if (denied) return denied;
  try {
    await executeOn(env.DB, "UPDATE notifications SET unread = 0", []);
    return ok({ ok: true });
  } catch (err) {
    return internalError(err);
  }
}
