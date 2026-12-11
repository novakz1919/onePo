import { Feed } from "@/components/feed";
import { getHomeFeed } from "@/lib/ssr-data";

/* 首页：首屏数据服务端直读 D1（复用公开接口同款 lib 逻辑），交互在客户端 Feed 叠加 */
export default async function Home({
  searchParams,
}: {
  searchParams: Promise<{ p?: string }>;
}) {
  const sp = await searchParams;
  const pageRaw = parseInt(sp.p ?? "1", 10);
  const page = Number.isFinite(pageRaw) && pageRaw > 0 ? pageRaw : 1;

  const initial = await getHomeFeed(page);

  return (
    <div className="page-inner">
      <Feed initial={initial} initialPage={page} />
    </div>
  );
}
