"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { CommentSection } from "@/components/comment-section";
import type { CommentFormHandle } from "@/components/comment-form";
import { DeletedBadge } from "@/components/deleted-badge";
import { IconBack, IconComment, IconHeart, IconPin } from "@/components/icons";
import { MarkdownRenderer } from "@/components/markdown-renderer";
import { ConfirmDialog } from "@/components/modal";
import { Page404 } from "@/components/page-404";
import { PostEditModal } from "@/components/post-edit-modal";
import { PostImages } from "@/components/post-images";
import { PostMenu } from "@/components/post-menu";
import { TimeAgo } from "@/components/time-ago";
import { toast } from "@/components/toast";
import { fmt } from "@/components/format";
import { useAdmin } from "@/hooks/use-admin";
import { useSite } from "@/hooks/use-site";
import { apiDelete, apiGet, apiPatch, apiPost, ApiError, type PostDetailData } from "@/hooks/api";

/* 详情页交互层：站长确认后一律调 /api/admin/*（含软删评论与软删帖子），否则公开接口。
   公开接口 404 时：游客渲染 404 页；站长再走管理接口（软删帖子可见）。 */
export function PostDetail({
  postId,
  initial,
  initialCpage,
}: {
  postId: number;
  initial: PostDetailData | null;
  initialCpage: number;
}) {
  const router = useRouter();
  const { admin } = useAdmin();
  const { site } = useSite();
  const [data, setData] = useState<PostDetailData | null>(initial);
  const [cpage, setCpage] = useState(initialCpage);
  const [notFound, setNotFound] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const dataRef = useRef(data);
  const cpageRef = useRef(cpage);
  const adminRef = useRef(false);
  const bootRef = useRef(false);
  const commentFormRef = useRef<CommentFormHandle>(null);

  dataRef.current = data;
  cpageRef.current = cpage;
  adminRef.current = admin === true;

  const load = useCallback(
    async (p: number) => {
      const base = adminRef.current ? "/api/admin" : "/api/public";
      try {
        let d = await apiGet<PostDetailData>(`${base}/posts/${postId}?cpage=${p}`);
        // 页码越界（删除导致的页数收缩）：退回最后一页
        if (d.comments.items.length === 0 && d.comments.totalPages > 0 && p > d.comments.totalPages) {
          d = await apiGet<PostDetailData>(`${base}/posts/${postId}?cpage=${d.comments.totalPages}`);
        }
        setData(d);
        setCpage(d.comments.page);
        if (d.comments.page > 1) {
          router.replace(`/post/${postId}?cpage=${d.comments.page}`, { scroll: false });
        } else {
          router.replace(`/post/${postId}`, { scroll: false });
        }
      } catch (e) {
        if (e instanceof ApiError && e.status === 404) setNotFound(true);
        /* 其余错误 toast 已由 api 层处理 */
      }
    },
    [postId, router]
  );

  useEffect(() => {
    if (admin === null || bootRef.current) return;
    bootRef.current = true;
    const cur = cpageRef.current;
    if (admin) {
      load(cur);
    } else if (!dataRef.current) {
      // 游客 SSR 自取失败（生产冷启动首请求）时客户端兜底重取；
      // 真 404（软删/不存在）由 load 捕获置 notFound
      load(cur);
    }
  }, [admin, load]);

  async function handleLike() {
    if (!data) return;
    const prev = data.post;
    setData({ ...data, post: { ...prev, liked: !prev.liked, likes: prev.likes + (prev.liked ? -1 : 1) } });
    try {
      const r = await apiPost<{ likes: number; liked: boolean }>(`/api/public/posts/${postId}/like`);
      setData((d) => (d ? { ...d, post: { ...d.post, likes: r.likes, liked: r.liked } } : d));
    } catch {
      setData((d) => (d ? { ...d, post: prev } : d));
    }
  }

  async function handlePin() {
    if (!data) return;
    try {
      await apiPatch(`/api/admin/posts/${postId}`, { pinned: !data.post.pinned });
      toast(data.post.pinned ? "已取消置顶" : "已置顶");
      load(cpageRef.current);
    } catch {
      /* 错误 toast 已由 api 层处理 */
    }
  }

  async function handleDelete() {
    setBusy(true);
    try {
      await apiDelete(`/api/admin/posts/${postId}`);
      toast("动态已删除（7 天后彻底清除）");
      setConfirmOpen(false);
      load(cpageRef.current);
    } catch {
      /* 错误 toast 已由 api 层处理 */
    } finally {
      setBusy(false);
    }
  }

  async function handleRestorePost() {
    if (restoring) return;
    setRestoring(true);
    try {
      await apiPost(`/api/admin/posts/${postId}/restore`);
      toast("已恢复");
      load(cpageRef.current);
    } catch {
      /* 错误 toast 已由 api 层处理 */
    } finally {
      setRestoring(false);
    }
  }

  if (notFound) return <Page404 />;
  if (!data) return null;

  const p = data.post;
  const deleted = p.deletedAt !== null;
  const isAdmin = admin === true;
  const ownerName = (site?.ownerName ?? "站长").trim() || "站长";

  return (
    <>
      <button className="back-link" onClick={() => router.push("/")}>
        <IconBack />
        返回首页
      </button>
      <article className={`detail-post ${deleted ? "deleted" : ""}`}>
        <div className="post-head">
          <span className="time">
            <TimeAgo ts={p.createdAt} />
          </span>
          {p.pinned && (
            <span className="pin-tag">
              <IconPin />
              置顶
            </span>
          )}
          {isAdmin && !deleted && (
            <PostMenu
              pinned={p.pinned}
              onPin={handlePin}
              onEdit={() => setEditOpen(true)}
              onDelete={() => setConfirmOpen(true)}
            />
          )}
        </div>
        {p.title ? <h1 className="detail-title">{p.title}</h1> : null}
        {p.md ? (
          <div className="md">
            <MarkdownRenderer md={p.md} />
          </div>
        ) : null}
        <PostImages images={p.images} md={p.md} />
        {deleted ? (
          <div style={{ marginTop: 12 }} aria-busy={restoring}>
            <div style={restoring ? { opacity: 0.5, pointerEvents: "none" } : undefined}>
              <DeletedBadge deletedAt={p.deletedAt ?? ""} onRestore={handleRestorePost} />
            </div>
          </div>
        ) : (
          <div className="detail-actions">
            <button
              className={`pill ${p.liked ? "liked" : ""}`}
              aria-label={`点赞（${p.likes}）`}
              onClick={handleLike}
            >
              <IconHeart />
              <span className="count">{fmt(p.likes)}</span>
            </button>
            <button
              className="pill"
              aria-label={`评论（${p.comments}）`}
              onClick={() => {
                commentFormRef.current?.focus();
              }}
            >
              <IconComment />
              <span>{fmt(p.comments)}</span>
            </button>
          </div>
        )}
      </article>
      <div className="detail-divider" />
      <div className="section-title">评论 {p.comments}</div>
      <CommentSection
        postId={postId}
        comments={data.comments}
        cpage={cpage}
        admin={isAdmin}
        ownerName={ownerName}
        onReload={() => load(cpageRef.current)}
        onPosted={(isReply) =>
          load(isReply ? cpageRef.current : Math.max(1, dataRef.current?.comments.totalPages ?? 1))
        }
        onPage={(n) => load(n)}
        formRef={commentFormRef}
      />
      <ConfirmDialog
        open={confirmOpen}
        title="删除动态"
        text="删除后原文保留删除标记，7 天内可恢复；期满彻底清除时，这条动态的图片/视频会一并从图床（R2）删除，不可恢复。"
        onConfirm={handleDelete}
        onClose={() => setConfirmOpen(false)}
        busy={busy}
      />
      <PostEditModal
        open={editOpen}
        postId={postId}
        initialTitle={p.title}
        initialMd={p.md}
        images={p.images}
        onSaved={() => {
          setEditOpen(false);
          load(cpageRef.current);
        }}
        onImagesChanged={() => load(cpageRef.current)}
        onClose={() => setEditOpen(false)}
      />
    </>
  );
}

