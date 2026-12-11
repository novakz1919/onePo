// POST /api/public/posts/:id/like → { likes, liked }
// Cookie anon_id 防重：存在→DELETE（liked=false），不存在→INSERT 并写通知（actorName=null）。
// 竞态：INSERT OR IGNORE 兜底（并发双请求第二个 changes=0，不再写通知）。
// 通知去重：同一帖子 24 小时内最多产生 1 条点赞通知（防 unlike→like 循环轰炸）。
// 防护：跨站请求 403；非站长按客户端 IP 限流 30 次/10 分钟（超限 429 + Retry-After）。

import { getCloudflareContext } from "@opennextjs/cloudflare";
import type { NextRequest } from "next/server";

import { isAdminRequest, isCrossSiteRequest } from "@/lib/admin";
import { executeOn, nowMs, queryOneOn } from "@/lib/db";
import { anonCookieHeader, anonIdOf, fail, internalError, isSecureRequest, ok, parseId } from "@/lib/http";
import { addNotification, hasRecentNotification, likeSnippet } from "@/lib/notify";
import { isLiked } from "@/lib/posts";
import { checkRateLimit } from "@/lib/rate";

const LIKE_NOTIFY_WINDOW_MS = 24 * 60 * 60 * 1000;

export async function POST(
  request: NextRequest,
  ctx: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { env } = await getCloudflareContext();
  try {
    const postId = parseId((await ctx.params).id);
    if (postId === null) return fail(404, "帖子不存在");
    // 跨站请求一律拒绝（点赞是公开写接口，不能只靠 Cookie 判定）
    if (isCrossSiteRequest(request)) return fail(403, "请求来源不受信任");
    const post = await queryOneOn<{ md: string }>(env.DB, "SELECT md FROM posts WHERE id = ? AND deleted_at IS NULL", [
      postId,
    ]);
    if (!post) return fail(404, "帖子不存在");
    // 站长同源请求豁免限流（与评论/留言一致）；无效帖子在限流前 404，不白耗配额
    if (!(await isAdminRequest(request))) {
      const rl = await checkRateLimit(env, "like", request);
      if (!rl.allowed) return fail(429, "操作过于频繁，请稍后再试", { "Retry-After": String(rl.retryAfterSec) });
    }

    const existingAnon = anonIdOf(request);
    const anonId = existingAnon ?? crypto.randomUUID();
    const exists = await isLiked(env.DB, postId, anonId);
    let liked: boolean;
    if (exists) {
      await executeOn(env.DB, "DELETE FROM likes WHERE post_id = ? AND anon_id = ?", [postId, anonId]);
      liked = false;
    } else {
      const res = await executeOn(env.DB, "INSERT OR IGNORE INTO likes (post_id, anon_id, created_at) VALUES (?, ?, ?)", [
        postId,
        anonId,
        nowMs(),
      ]);
      liked = true;
      // changes>0 = 本次真正新插入（并发撞主键时 changes=0，跳过通知避免重复）
      if ((res.meta.changes ?? 0) > 0) {
        const recent = await hasRecentNotification(env, { type: "like", postId, actorName: null }, LIKE_NOTIFY_WINDOW_MS);
        if (!recent) {
          // 通知写入尽力而为：失败不阻塞点赞结果
          try {
            await addNotification(env, { type: "like", postId, actorName: null, snippet: likeSnippet(post.md) });
          } catch (err) {
            console.error("like notification failed:", err);
          }
        }
      }
    }

    const countRow = await queryOneOn<{ c: number }>(env.DB, "SELECT COUNT(*) AS c FROM likes WHERE post_id = ?", [
      postId,
    ]);
    const headers = new Headers();
    if (!existingAnon) {
      headers.set("Set-Cookie", anonCookieHeader(anonId, isSecureRequest(request)));
    }
    return ok({ likes: countRow?.c ?? 0, liked }, 200, headers);
  } catch (err) {
    return internalError(err);
  }
}
