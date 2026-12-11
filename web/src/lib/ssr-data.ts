// SSR 首屏数据层：页面服务端组件直接读 D1 组装（与公开 API 同构）。
// 背景：部署在 Workers 上时，Worker 内对自身域名的 HTTP 自取（fetch origin/api/...）
// 在生产与本地都会失败，导致 SSR 首屏数据缺失、游客渲染 404（实测复现）。
// 故 SSR 一律直连绑定，与 API 路由共用 lib 函数，保证页面数据与接口数据一致。

import { cookies } from "next/headers";
import { getCloudflareContext } from "@opennextjs/cloudflare";

import { getAboutData } from "@/lib/about";
import { loadCommentPage } from "@/lib/comments";
import { paged } from "@/lib/http";
import { toBool } from "@/lib/json";
import { getLinksData } from "@/lib/links";
import { listMessagesPage, messagesToApi } from "@/lib/messages";
import { getPostRow, listPostsToApi, postToApi } from "@/lib/posts";
import { readSettingsMap } from "@/lib/settings";
import type { AboutData, LinksData, Message, PageData, Post, PostDetailData } from "@/hooks/api";

/** 读取访客 anon_id Cookie（SSR 直读 D1 时保持 liked 状态与 API 一致） */
async function anonIdFromCookies(): Promise<string | null> {
  try {
    const store = await cookies();
    return store.get("anon_id")?.value ?? null;
  } catch {
    return null;
  }
}

/** 首页动态流（公开视角，停用/异常 → null 由客户端 Feed 兜底） */
export async function getHomeFeed(page: number): Promise<PageData<Post> | null> {
  try {
    const { env } = await getCloudflareContext();
    const { items, total } = await listPostsToApi(env.DB, page, false, false, await anonIdFromCookies());
    return paged(items, page, total);
  } catch {
    return null;
  }
}

/** 友链页（停用 → null → 客户端按站长/游客二判渲染） */
export async function getLinksForSSR(): Promise<LinksData | null> {
  try {
    const { env } = await getCloudflareContext();
    const data = await getLinksData(env);
    if (!data.linksOn) return null;
    return { links: data.links, linksFoot: data.linksFoot };
  } catch {
    return null;
  }
}

/** 关于页（停用 → null） */
export async function getAboutForSSR(): Promise<AboutData | null> {
  try {
    const { env } = await getCloudflareContext();
    const data = await getAboutData(env);
    if (!data.aboutOn) return null;
    return {
      aboutMd: data.aboutMd,
      totalLikes: data.totalLikes,
      totalPosts: data.totalPosts,
      totalComments: data.totalComments,
    };
  } catch {
    return null;
  }
}

/** 留言板（停用 → null；仅未软删） */
export async function getMessagesForSSR(page: number): Promise<PageData<Message> | null> {
  try {
    const { env } = await getCloudflareContext();
    const map = await readSettingsMap(env.DB);
    if (!toBool(map.get("guestbook_on"))) return null;
    const { rows, replies, total } = await listMessagesPage(env.DB, page, false);
    return paged(messagesToApi(rows, replies), page, total);
  } catch {
    return null;
  }
}

/** 帖子详情 + 评论分页（不存在或软删 → null → 客户端二判） */
export async function getPostDetailForSSR(postId: number, cpage: number): Promise<PostDetailData | null> {
  try {
    const { env } = await getCloudflareContext();
    const row = await getPostRow(env.DB, postId, false, false);
    if (!row) return null;
    const { comments, total } = await loadCommentPage(env.DB, postId, cpage, false, false);
    const post = await postToApi(env.DB, row, await anonIdFromCookies());
    return { post, comments: paged(comments, cpage, total) };
  } catch {
    return null;
  }
}
