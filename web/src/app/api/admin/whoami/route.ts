// GET /api/admin/whoami → { admin: true }（Access 已放行才会执行到）

import { getCloudflareContext } from "@opennextjs/cloudflare";
import type { NextRequest } from "next/server";

import { requireAdmin } from "@/lib/admin";
import { ok } from "@/lib/http";

export async function GET(request: NextRequest): Promise<Response> {
  const { env } = await getCloudflareContext();
  void env; // 本接口无需绑定，仅按统一约定获取上下文
  const denied = await requireAdmin(request);
  if (denied) return denied;
  return ok({ admin: true });
}
