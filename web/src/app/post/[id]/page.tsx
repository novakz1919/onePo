import { cache } from "react";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { getCloudflareContext } from "@opennextjs/cloudflare";

import { PostDetail } from "@/components/post-detail";
import { isAdminRequest } from "@/lib/admin";
import { excerptOf, plainTextOf } from "@/lib/excerpt";
import { getPostDetailForSSR } from "@/lib/ssr-data";
import { jsonLdScript } from "@/lib/jsonld";
import { getSettings, readSettingsMap } from "@/lib/settings";
import type { Post } from "@/lib/types";

/* 同一请求内 generateMetadata 与页面渲染共享一次 D1 查询（React cache 按参数记忆） */
const getDetail = cache(getPostDetailForSSR);

/** 路径参数 id：正整数，否则 0（与客户端二判约定一致） */
function parsePostId(raw: string): number {
  const id = parseInt(raw, 10);
  return Number.isFinite(id) && id > 0 ? id : 0;
}

/** cpage 参数：整数且 ≥1，否则回退 1 */
function parseCpage(raw: string | undefined): number {
  const p = parseInt(raw ?? "1", 10);
  return Number.isFinite(p) && p > 0 ? p : 1;
}

/* 详情页 metadata：title = 帖子标题（无标题则 md 纯文本前 60 字，空则「帖子 #id」）、
   description = 完整句摘要（≤120 字）；不存在/软删 → 「帖子不存在」。
   OG/Twitter 卡片带帖子配图（取前 3 张，绝对 URL 由请求 Host 拼出）。 */
export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const postId = parsePostId((await params).id);
  const detail = postId > 0 ? await getDetail(postId, 1) : null;
  if (!detail) return { title: "帖子不存在" };
  const plain = plainTextOf(detail.post.md);
  const title = postHeadline(detail.post, postId);
  const description = excerptOf(detail.post.md, 120) || plain.slice(0, 120);
  const host = (await headers()).get("host") ?? "";
  const images = host ? detail.post.images.slice(0, 3).map((k) => `https://${host}${k}`) : [];
  // 无配图：回退站点 logo（与 layout 的站点级兜底同源），保证 OG/Twitter 卡片有图
  let ogImages = images;
  if (ogImages.length === 0 && host) {
    const fallback = await fallbackImage(host);
    if (fallback) ogImages = [fallback];
  }
  return {
    title,
    description,
    alternates: { canonical: `/post/${postId}` },
    openGraph: { type: "article", title, description, images: ogImages },
    twitter: { card: "summary_large_image", title, description, images: ogImages },
  };
}

/** 无配图帖子的 OG 兜底图：站点 logo（/static/logo?v=<版本>）拼绝对 URL；无 logo/失败回 null */
async function fallbackImage(host: string): Promise<string | null> {
  try {
    const { env } = await getCloudflareContext();
    const logo = (await getSettings(env)).logoUrl;
    return logo ? `https://${host}${logo}` : null;
  } catch {
    return null;
  }
}

/** 帖子标题口径（metadata 与 JSON-LD 共用）：标题优先，无则纯文本前 60 字，再无回退 #id */
function postHeadline(post: Post, postId: number): string {
  const plain = plainTextOf(post.md);
  return post.title.trim() || (plain.slice(0, 60) || `帖子 #${postId}`);
}

/** BlogPosting 结构化数据（SEO）：headline/日期/配图/作者（站长名），无配图时省略 image。
 *  返回对象而非字符串：序列化与转义统一走 lib/jsonld.ts（SEC-004），避免标题里的 `</script>` 逃逸。 */
async function blogPostingJsonLd(post: Post, postId: number): Promise<Record<string, unknown>> {
  const host = (await headers()).get("host") ?? "";
  const ld: Record<string, unknown> = {
    "@context": "https://schema.org",
    "@type": "BlogPosting",
    headline: postHeadline(post, postId),
    datePublished: post.createdAt,
    dateModified: post.updatedAt,
  };
  const firstImage = post.images[0];
  if (host && firstImage) ld.image = [`https://${host}${firstImage}`];
  try {
    const { env } = await getCloudflareContext();
    const map = await readSettingsMap(env.DB);
    const owner = map.get("owner_name") ?? "站长";
    ld.author = { "@type": "Person", name: owner };
  } catch {
    // 结构化数据尽力而为：设置读取失败不阻塞页面
  }
  return ld;
}

/** 页面请求 → 站长态：isAdminRequest 只看 Cf-Access-Jwt-Assertion 与本机旁路，URL 仅作容器 */
async function isAdminRequestFromHeaders(): Promise<boolean> {
  const h = await headers();
  return isAdminRequest(new Request("https://internal.invalid/", { headers: h }));
}

/* 详情页：首屏数据服务端直读 D1（公开视角）；
   不存在或软删 → 游客直接 notFound()（真 404）；站长二判：
   ① 生产 Access 仅保护 /api/admin/*，页面请求不带 JWT，故用 ?preview=1 显式预览
   ② 本地 ADMIN_BYPASS 时 isAdminRequestFromHeaders 直接放行 */
export default async function PostPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ cpage?: string; preview?: string }>;
}) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const postId = parsePostId(id);
  const cpage = parseCpage(sp.cpage);
  const preview = sp.preview === "1";

  const initial = postId > 0 ? await getDetail(postId, cpage) : null;
  if (!initial && !preview && !(await isAdminRequestFromHeaders())) {
    notFound();
  }

  return (
    <div className="page-inner">
      {initial && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: jsonLdScript(await blogPostingJsonLd(initial.post, postId)) }}
        />
      )}
      <PostDetail postId={postId} initial={initial} initialCpage={cpage} />
    </div>
  );
}
