// GET /api/admin/site → SiteSettings；PATCH /api/admin/site 部分字段更新

import { getCloudflareContext } from "@opennextjs/cloudflare";
import type { NextRequest } from "next/server";

import { requireAdmin } from "@/lib/admin";
import { fail, internalError, ok, readJson } from "@/lib/http";
import { applySitePatch, getSettings } from "@/lib/settings";
import { parseSitePatch } from "@/lib/validate";

export async function GET(request: NextRequest): Promise<Response> {
  const { env } = await getCloudflareContext();
  const denied = await requireAdmin(request);
  if (denied) return denied;
  try {
    return ok(await getSettings(env));
  } catch (err) {
    return internalError(err);
  }
}

export async function PATCH(request: NextRequest): Promise<Response> {
  const { env } = await getCloudflareContext();
  const denied = await requireAdmin(request);
  if (denied) return denied;
  try {
    const body = await readJson(request);
    const patch = parseSitePatch(body);
    if (typeof patch === "string") return fail(400, patch);
    return ok(await applySitePatch(env, patch));
  } catch (err) {
    return internalError(err);
  }
}
