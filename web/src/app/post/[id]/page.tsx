import { cache } from "react";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";

import { PostDetail } from "@/components/post-detail";
import { isAdminRequest } from "@/lib/admin";
import { excerptOf, plainTextOf } from "@/lib/excerpt";
import { getPostDetailForSSR } from "@/lib/ssr-data";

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
   description = 完整句摘要（≤120 字）；不存在/软删 → 「帖子不存在」。 */
export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const postId = parsePostId((await params).id);
  const detail = postId > 0 ? await getDetail(postId, 1) : null;
  if (!detail) return { title: "帖子不存在" };
  const plain = plainTextOf(detail.post.md);
  const title = detail.post.title.trim() || (plain.slice(0, 60) || `帖子 #${postId}`);
  const description = excerptOf(detail.post.md, 120) || plain.slice(0, 120);
  return {
    title,
    description,
    alternates: { canonical: `/post/${postId}` },
    openGraph: { type: "article", title, description },
  };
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
      <PostDetail postId={postId} initial={initial} initialCpage={cpage} />
    </div>
  );
}
