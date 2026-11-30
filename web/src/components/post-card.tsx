"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { IconComment, IconHeart, IconPin } from "@/components/icons";
import { MarkdownRenderer } from "@/components/markdown-renderer";
import { PostExcerpt } from "@/components/post-excerpt";
import { TimeAgo } from "@/components/time-ago";
import { PostImages } from "@/components/post-images";
import { PostMenu } from "@/components/post-menu";
import { DeletedBadge } from "@/components/deleted-badge";
import { ConfirmDialog } from "@/components/modal";
import { PostEditModal } from "@/components/post-edit-modal";
import { toast } from "@/components/toast";
import { fmt } from "@/components/format";
import { apiDelete, apiPatch, apiPost, type Post } from "@/hooks/api";

function headingFromMd(md: string): string {  const first = md.split("\n").map((line) => line.trim()).find(Boolean) ?? "";
  const plain = first
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/^#{1,6}\s*/, "")
    .replace(/[-*_`~>#]/g, "")
    .replace(/<[^>]*>/g, "")
    .trim();
  return plain.length > 60 ? plain.slice(0, 60) + "…" : plain;
}

/* 首页帖子卡片（照原型 postA）：点赞乐观更新；置顶/编辑/删除/恢复走管理接口。 */
export function PostCard({ post: initial, admin, onChanged }: { post: Post; admin: boolean; onChanged: () => void }) {
  const router = useRouter();
  const [p, setP] = useState(initial);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [restoring, setRestoring] = useState(false);

  useEffect(() => setP(initial), [initial]);

  const deleted = p.deletedAt !== null;

  async function handleLike() {
    const prev = p;
    setP({ ...p, liked: !p.liked, likes: p.likes + (p.liked ? -1 : 1) });
    try {
      const r = await apiPost<{ likes: number; liked: boolean }>(`/api/public/posts/${p.id}/like`);
      setP((cur) => ({ ...cur, likes: r.likes, liked: r.liked }));
    } catch {
      setP(prev);
    }
  }

  async function handlePin() {
    try {
      await apiPatch(`/api/admin/posts/${p.id}`, { pinned: !p.pinned });
      toast(p.pinned ? "已取消置顶" : "已置顶");
      onChanged();
    } catch {
      /* 错误 toast 已由 api 层处理 */
    }
  }

  async function handleDelete() {
    setBusy(true);
    try {
      await apiDelete(`/api/admin/posts/${p.id}`);
      toast("动态已删除（7 天后彻底清除）");
      setConfirmOpen(false);
      onChanged();
    } catch {
      /* 错误 toast 已由 api 层处理 */
    } finally {
      setBusy(false);
    }
  }

  async function handleRestore() {
    if (restoring) return;
    setRestoring(true);
    try {
      await apiPost(`/api/admin/posts/${p.id}/restore`);
      toast("已恢复");
      onChanged();
    } catch {
      /* 错误 toast 已由 api 层处理 */
    } finally {
      setRestoring(false);
    }
  }

  return (
    <article className={`post-a ${deleted ? "deleted" : ""}`}>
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
        {admin && !deleted && (
          <PostMenu
            pinned={p.pinned}
            onPin={handlePin}
            onEdit={() => setEditOpen(true)}
            onDelete={() => setConfirmOpen(true)}
          />
        )}
      </div>
      {p.title ? (
        <>
          <h2 className="post-title">
            {/* 已删除的帖子游客不可访问详情，标题不做链接，避免管理员点到 404 */}
            {deleted ? p.title : <Link href={`/post/${p.id}`}>{p.title}</Link>}
          </h2>
          <PostExcerpt md={p.md} />
          {!deleted && (
            <Link className="read-more" href={`/post/${p.id}`}>
              阅读全文 ›
            </Link>
          )}
        </>
      ) : (
        <>
          {p.md ? <h2 className="sr-only">{headingFromMd(p.md)}</h2> : null}
          {p.md ? (
            <div className="md">
              <MarkdownRenderer md={p.md} />
            </div>
          ) : null}
          <PostImages images={p.images} md={p.md} />
        </>
      )}
      {deleted ? (
        <div aria-busy={restoring} style={restoring ? { opacity: 0.5, pointerEvents: "none" } : undefined}>
          <DeletedBadge deletedAt={p.deletedAt ?? ""} onRestore={handleRestore} />
        </div>
      ) : (
        <div className="post-actions">
          <button className={`act ${p.liked ? "liked" : ""}`} aria-label={`点赞（${p.likes}）`} onClick={handleLike}>
            <IconHeart />
            <span className="count">{fmt(p.likes)}</span>
          </button>
          <button
            className="act"
            aria-label={`评论（${p.comments}）`}
            onClick={() => router.push(`/post/${p.id}`)}
          >
            <IconComment />
            <span className="count">{fmt(p.comments)}</span>
          </button>
        </div>
      )}
      {p.pinned && <div className="pin-sep" />}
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
        postId={p.id}
        initialTitle={p.title}
        initialMd={p.md}
        images={p.images}
        onSaved={() => {
          setEditOpen(false);
          onChanged();
        }}
        onImagesChanged={() => onChanged()}
        onClose={() => setEditOpen(false)}
      />
    </article>
  );
}

