"use client";

import { useEffect, useRef, useState } from "react";
import { MarkdownRenderer } from "@/components/markdown-renderer";
import { EditModal } from "@/components/modal";
import { Page404 } from "@/components/page-404";
import { toast } from "@/components/toast";
import { apiGet, apiPatch, type AboutData, type SiteSettings } from "@/hooks/api";
import { useAdmin } from "@/hooks/use-admin";
import { useSite } from "@/hooks/use-site";

interface AboutState {
  aboutMd: string;
  totalLikes: number | null;
  totalPosts: number | null;
  totalComments: number | null;
}

/* 关于页（照原型 renderAbout）：Markdown 渲染 + 帖子/评论/获赞统计 + 站长编辑（支持插图上传）。
   游客在页面停用时渲染 404 内容；站长停用状态下取管理接口的 aboutMd（统计不展示）。 */
export function AboutPage({ initial }: { initial: AboutData | null }) {
  const { admin } = useAdmin();
  const { refreshSite } = useSite();
  const [data, setData] = useState<AboutState | null>(
    initial
      ? {
          aboutMd: initial.aboutMd,
          totalLikes: initial.totalLikes,
          totalPosts: initial.totalPosts,
          totalComments: initial.totalComments,
        }
      : null
  );
  const [editOpen, setEditOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const bootRef = useRef(false);

  const isAdmin = admin === true;

  useEffect(() => {
    if (admin === null || bootRef.current) return;
    bootRef.current = true;
    if (isAdmin) {
      if (!data) {
        // 页面停用时公开接口 404 → 取管理接口的 aboutMd
        apiGet<SiteSettings>("/api/admin/site")
          .then((s) => setData({ aboutMd: s.aboutMd, totalLikes: null, totalPosts: null, totalComments: null }))
          .catch(() => {
            /* 错误 toast 已由 api 层处理 */
          });
      }
      return;
    }
    if (!data) {
      // 游客 SSR 自取失败（生产冷启动首请求）时客户端兜底；停用 → 公开接口 404 → Page404
      apiGet<AboutData>("/api/public/about")
        .then((d) =>
          setData({
            aboutMd: d.aboutMd,
            totalLikes: d.totalLikes,
            totalPosts: d.totalPosts,
            totalComments: d.totalComments,
          })
        )
        .catch(() => {
          /* 错误 toast 已由 api 层处理 */
        });
    }
  }, [admin, isAdmin, data]);

  async function handleSave(text: string) {
    setBusy(true);
    try {
      await apiPatch("/api/admin/site", { aboutMd: text });
      toast("关于页已更新");
      setEditOpen(false);
      setData((d) => (d ? { ...d, aboutMd: text } : d));
      refreshSite();
    } catch {
      /* 错误 toast 已由 api 层处理 */
    } finally {
      setBusy(false);
    }
  }

  if (admin !== null && !isAdmin && !data) return <Page404 />;
  if (!data) return null;

  return (
    <>
      <div className="page-head">
        <h1 className="page-title">关于</h1>
        {isAdmin && (
          <button className="btn-ghost" onClick={() => setEditOpen(true)}>
            编辑
          </button>
        )}
      </div>
      <div className="about-prose md">
        <MarkdownRenderer md={data.aboutMd} />
      </div>
      {data.totalLikes !== null && (
        <div className="about-stats">
          <div className="about-stat">
            <b>{data.totalPosts}</b>
            <span>帖子</span>
          </div>
          <div className="about-stat">
            <b>{data.totalComments}</b>
            <span>评论</span>
          </div>
          <div className="about-stat">
            <b>{data.totalLikes}</b>
            <span>获赞</span>
          </div>
        </div>
      )}
      <EditModal
        open={editOpen}
        title="编辑关于页"
        initial={data.aboutMd}
        onSubmit={handleSave}
        onClose={() => setEditOpen(false)}
        busy={busy}
        imageUpload
      />
    </>
  );
}
