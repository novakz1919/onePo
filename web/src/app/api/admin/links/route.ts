// GET /api/admin/links → { links, linksFoot }（停用时不 404）；POST /api/admin/links → 201 Link

import { getCloudflareContext } from "@opennextjs/cloudflare";
import type { NextRequest } from "next/server";

import { requireAdmin } from "@/lib/admin";
import { executeOn, nowMs, queryOneOn } from "@/lib/db";
import { fail, internalError, ok, readJson } from "@/lib/http";
import { linkToJson } from "@/lib/json";
import { getLinksData } from "@/lib/links";
import type { LinkRow } from "@/lib/types";
import { parseLink } from "@/lib/validate";

export async function GET(request: NextRequest): Promise<Response> {
  const { env } = await getCloudflareContext();
  const denied = await requireAdmin(request);
  if (denied) return denied;
  try {
    const data = await getLinksData(env);
    return ok({ links: data.links, linksFoot: data.linksFoot });
  } catch (err) {
    return internalError(err);
  }
}

export async function POST(request: NextRequest): Promise<Response> {
  const { env } = await getCloudflareContext();
  const denied = await requireAdmin(request);
  if (denied) return denied;
  try {
    const body = await readJson(request);
    const input = parseLink(body);
    if (typeof input === "string") return fail(400, input);
    const res = await executeOn(
      env.DB,
      "INSERT INTO links (name, url, avatar, sort, created_at) VALUES (?, ?, ?, 0, ?)",
      [input.name, input.url, input.avatar, nowMs()],
    );
    const row = await queryOneOn<LinkRow>(env.DB, "SELECT * FROM links WHERE id = ?", [res.meta.last_row_id]);
    if (!row) throw new Error("link insert failed");
    return ok(linkToJson(row), 201);
  } catch (err) {
    return internalError(err);
  }
}
