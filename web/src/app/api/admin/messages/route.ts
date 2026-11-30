// GET /api/admin/messages?page=N → 分页列表（含未审核与软删；停用时不 404，站长始终可看可恢复）
// POST /api/admin/messages → 站长回复（body { md, parentId }），自动审核通过并邮件通知被回复游客

import { getCloudflareContext } from "@opennextjs/cloudflare";
import type { NextRequest } from "next/server";

import { requireAdmin } from "@/lib/admin";
import { getMessageRow, insertMessage, listMessagesPage, messagesToApi } from "@/lib/messages";
import { emailToHash } from "@/lib/gravatar";
import { fail, internalError, ok, pageFrom, paged, readJson } from "@/lib/http";
import { messageToJson } from "@/lib/json";
import { visitorReplyMail, sendSiteMail } from "@/lib/mailer";
import { readSettingsMap } from "@/lib/settings";
import { isRecord, parseAdminCommentMd } from "@/lib/validate";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest): Promise<Response> {
  const { env } = await getCloudflareContext();
  const denied = await requireAdmin(request);
  if (denied) return denied;
  try {
    const page = pageFrom(request.nextUrl.searchParams);
    const { rows, replies, total } = await listMessagesPage(env.DB, page, true, true);
    return ok(paged(messagesToApi(rows, replies), page, total));
  } catch (err) {
    return internalError(err);
  }
}

export async function POST(request: NextRequest): Promise<Response> {
  const { env, ctx } = await getCloudflareContext();
  const denied = await requireAdmin(request);
  if (denied) return denied;
  try {
    const body = await readJson(request);
    const parsed = parseAdminCommentMd(body);
    if (typeof parsed === "string") return fail(400, parsed);

    let parentId: number | null = null;
    if (isRecord(body) && body.parentId !== undefined && body.parentId !== null) {
      const raw = body.parentId;
      if (typeof raw !== "number" || !Number.isInteger(raw) || raw <= 0) return fail(400, "回复对象无效");
      const parent = await getMessageRow(env.DB, raw);
      if (!parent || parent.parent_id !== null || parent.deleted_at !== null) return fail(400, "回复对象无效");
      parentId = raw;
    }

    const map = await readSettingsMap(env.DB);
    const ownerName = (map.get("owner_name") ?? "站长").trim() || "站长";
    const row = await insertMessage(env.DB, {
      name: ownerName,
      emailHash: emailToHash(""),
      emailPlain: "",
      website: null,
      md: parsed.md,
      parentId,
      isAdmin: true,
    });

    // 站长回复 → 邮件通知被回复的游客（尽力而为，绝不阻塞）
    if (parentId !== null) {
      const parent = await getMessageRow(env.DB, parentId);
      const targetEmail = parent?.email_plain ?? null;
      if (targetEmail) {
        const host = new URL(request.url).host;
        ctx.waitUntil(
          (async () => {
            await sendSiteMail(
              env,
              targetEmail,
              visitorReplyMail(
                { siteName: map.get("site_name") ?? "", siteUrl: host },
                "留言",
                ownerName,
                parsed.md,
                `https://${host}/guestbook`,
              ),
              map.get("site_name") ?? "博客",
            );
          })(),
        );
      }
    }

    return ok(messageToJson(row), 201);
  } catch (err) {
    return internalError(err);
  }
}
