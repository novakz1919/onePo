// PATCH /api/admin/links/:id → Link；DELETE /api/admin/links/:id → { ok: true }

import { getCloudflareContext } from "@opennextjs/cloudflare";
import type { NextRequest } from "next/server";

import { requireAdmin } from "@/lib/admin";
import { executeOn, queryOneOn } from "@/lib/db";
import { fail, internalError, ok, parseId, readJson } from "@/lib/http";
import { linkToJson } from "@/lib/json";
import type { LinkRow } from "@/lib/types";
import { parseLink } from "@/lib/validate";

export async function PATCH(
  request: NextRequest,
  ctx: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { env } = await getCloudflareContext();
  const denied = await requireAdmin(request);
  if (denied) return denied;
  try {
    const linkId = parseId((await ctx.params).id);
    if (linkId === null) return fail(404, "友链不存在");
    const exists = await queryOneOn<{ id: number }>(env.DB, "SELECT id FROM links WHERE id = ?", [linkId]);
    if (!exists) return fail(404, "友链不存在");
    const body = await readJson(request);
    const input = parseLink(body);
    if (typeof input === "string") return fail(400, input);
    await executeOn(env.DB, "UPDATE links SET name = ?, url = ?, avatar = ? WHERE id = ?", [
      input.name,
      input.url,
      input.avatar,
      linkId,
    ]);
    const row = await queryOneOn<LinkRow>(env.DB, "SELECT * FROM links WHERE id = ?", [linkId]);
    if (!row) throw new Error("link update failed");
    return ok(linkToJson(row));
  } catch (err) {
    return internalError(err);
  }
}

export async function DELETE(
  request: NextRequest,
  ctx: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { env } = await getCloudflareContext();
  const denied = await requireAdmin(request);
  if (denied) return denied;
  try {
    const linkId = parseId((await ctx.params).id);
    if (linkId === null) return fail(404, "友链不存在");
    const exists = await queryOneOn<{ id: number }>(env.DB, "SELECT id FROM links WHERE id = ?", [linkId]);
    if (!exists) return fail(404, "友链不存在");
    await executeOn(env.DB, "DELETE FROM links WHERE id = ?", [linkId]);
    return ok({ ok: true });
  } catch (err) {
    return internalError(err);
  }
}
