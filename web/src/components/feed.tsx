"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Composer } from "@/components/composer";
import { PostCard } from "@/components/post-card";
import { Pagination } from "@/components/pagination";
import { apiGet, type PageData, type Post } from "@/hooks/api";
import { useAdmin } from "@/hooks/use-admin";
import { useSite } from "@/hooks/use-site";

/* 首页信息流：首屏数据由服务端组件读取（initial），
   管理员身份确认后改调 /api/admin/posts（含软删条目）。 */
export function Feed({ initial, initialPage }: { initial: PageData<Post> | null; initialPage: number }) {
  const router = useRouter();
  const { admin } = useAdmin();
  const { site } = useSite();
  const [data, setData] = useState<PageData<Post> | null>(initial);
  const [page, setPage] = useState(initialPage);
  const dataRef = useRef(data);
  const pageRef = useRef(page);
  const adminRef = useRef(false);
  const bootRef = useRef(false);

  dataRef.current = data;
  pageRef.current = page;
  adminRef.current = admin === true;

  const fetchPage = useCallback(
    async (p: number, forceAdmin: boolean) => {
      const base = forceAdmin ? "/api/admin" : "/api/public";
      const get = (pg: number) => apiGet<PageData<Post>>(`${base}/posts?page=${pg}`);
      try {
        let d = await get(p);
        if (d.items.length === 0 && d.totalPages > 0 && p > 1) {
          // 当前页被删空 → 退回最后一页
          d = await get(Math.max(1, d.totalPages));
        }
        setData(d);
        setPage(d.page);
        if (d.page === 1) router.replace("/", { scroll: false });
        else router.replace(`/?p=${d.page}`, { scroll: false });
      } catch {
        /* 错误 toast 已由 api 层处理 */
      }
    },
    [router]
  );

  useEffect(() => {
    if (admin === null || bootRef.current) return;
    bootRef.current = true;
    const cur = pageRef.current;
    if (admin) {
      // 站长视角：一律调管理接口（含软删条目）
      fetchPage(cur, true);
    } else if (!dataRef.current) {
      // 服务端首屏拉取失败 → 客户端兜底
      fetchPage(cur, false);
    }
  }, [admin, fetchPage]);

  const handleChanged = useCallback(() => {
    fetchPage(pageRef.current, adminRef.current);
  }, [fetchPage]);

  const handlePublished = useCallback(() => {
    fetchPage(1, true);
  }, [fetchPage]);

  return (
    <>
      <h1 className="sr-only">{(site?.siteName ?? "").trim() || "博客"}</h1>
      {admin && <Composer onPublished={handlePublished} />}
      {data && data.items.length === 0 && <p className="aux">还没有内容</p>}
      {data?.items.map((post) => (
        <PostCard key={post.id} post={post} admin={admin === true} onChanged={handleChanged} />
      ))}
      {data && <Pagination total={data.total} page={page} onPage={(n) => fetchPage(n, adminRef.current)} />}
    </>
  );
}
