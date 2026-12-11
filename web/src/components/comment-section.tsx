"use client";

import { useRef, useState, type RefObject } from "react";
import { Avatar } from "@/components/avatar";
import { CommentForm, type CommentFormHandle } from "@/components/comment-form";
import { DeletedBadge } from "@/components/deleted-badge";
import { IconX } from "@/components/icons";
import { PlainText } from "@/components/plain-text";
import { TimeAgo } from "@/components/time-ago";
import { Pagination } from "@/components/pagination";
import { ConfirmDialog } from "@/components/modal";
import { toast } from "@/components/toast";
import { apiDelete, apiPost, PAGE_SIZE, type Comment, type PageData } from "@/hooks/api";
import { useSite } from "@/hooks/use-site";

/* 评论区：评论列表（一层嵌套回复，树形+顺序标记）+ 评论表单 + 分页 + 删除/恢复。
   点「回复」在当前位置就地打开回复框，发表/取消后消失。 */
export function CommentSection({
  postId,
  comments,
  cpage,
  admin,
  ownerName,
  onReload,
  onPosted,
  onPage,
  formRef,
}: {
  postId: number;
  comments: PageData<Comment>;
  cpage: number;
  admin: boolean;
  ownerName: string;
  onReload: () => void;
  /** 发表成功后回调（isReply=true 表示回复，页码不变；否则新顶层评论在最后一页） */
  onPosted?: (isReply: boolean) => void;
  onPage: (page: number) => void;
  /** 详情页评论 pill 聚焦用 */
  formRef?: RefObject<CommentFormHandle | null>;
}) {
  const innerRef = useRef<CommentFormHandle>(null);
  const effectiveRef = formRef ?? innerRef;
  const [confirmTarget, setConfirmTarget] = useState<{ id: number; isReply: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  /** 恢复/审核请求进行中的评论 id（防双击） */
  const [rowBusy, setRowBusy] = useState<number | null>(null);
  /** 内嵌回复框目标（点击「回复」的评论 id + 昵称）；回复一律挂到所属顶层评论 */
  const [replyTo, setReplyTo] = useState<{ id: number; name: string } | null>(null);

  async function handleDelete() {
    if (!confirmTarget) return;
    setBusy(true);
    try {
      await apiDelete(`/api/admin/comments/${confirmTarget.id}`);
      toast(confirmTarget.isReply ? "回复已删除（7 天后彻底清除）" : "评论已删除（7 天后彻底清除）");
      setConfirmTarget(null);
      onReload();
    } catch {
      /* 错误 toast 已由 api 层处理 */
    } finally {
      setBusy(false);
    }
  }

  async function handleRestore(id: number) {
    if (rowBusy !== null) return;
    setRowBusy(id);
    try {
      await apiPost(`/api/admin/comments/${id}/restore`);
      toast("已恢复");
      onReload();
    } catch {
      /* 错误 toast 已由 api 层处理 */
    } finally {
      setRowBusy(null);
    }
  }

  /** 立即彻底删除（跳过 7 天窗口）：回复随父评论一并删除，不可恢复 */
  async function handlePurge(id: number): Promise<boolean> {
    if (rowBusy !== null) return false;
    setRowBusy(id);
    try {
      await apiDelete(`/api/admin/comments/${id}/purge`);
      toast("已彻底删除");
      onReload();
      return true;
    } catch {
      /* 错误 toast 已由 api 层处理 */
      return false;
    } finally {
      setRowBusy(null);
    }
  }

  async function handleApprove(id: number) {
    if (rowBusy !== null) return;
    setRowBusy(id);
    try {
      await apiPost(`/api/admin/comments/${id}/approve`);
      toast("已审核通过");
      onReload();
    } catch {
      /* 错误 toast 已由 api 层处理 */
    } finally {
      setRowBusy(null);
    }
  }

  /** 内嵌回复框发表/取消：收起并刷新（回复不改变顶层分页） */
  function closeReplyAnd(isReply: boolean) {
    setReplyTo(null);
    if (onPosted) onPosted(isReply);
    else onReload();
  }

  return (
    <>
      <CommentForm
        ref={effectiveRef}
        postId={postId}
        admin={admin}
        ownerName={ownerName}
        onPosted={(isReply) => {
          if (onPosted) onPosted(isReply);
          else onReload();
        }}
      />
      <div>
        {comments.items.map((c, i) => {
          const num = (cpage - 1) * PAGE_SIZE + i + 1;
          const no = `#${num}`;
          // 本组内 id → 顺序标记（顶级 + 各回复），供「回复 #N.M」引用标签查找
          const noMap = new Map<number, string>([[c.id, no]]);
          c.replies.forEach((r, j) => {
            noMap.set(r.id, `${no}.${j + 1}`);
          });
          const noOf = (id: number) => noMap.get(id) ?? no;
          return (
            <CommentRow
              key={c.id}
              c={c}
              isReply={false}
              parentTopId={c.id}
              admin={admin}
              no={no}
              noOf={noOf}
              postId={postId}
              ownerName={ownerName}
              replyTargetId={replyTo?.id ?? null}
              busy={rowBusy !== null}
              onReply={(id, n) => setReplyTo({ id, name: n })}
              onPostedReply={closeReplyAnd}
              onCancelReply={() => setReplyTo(null)}
              onDelete={(row) => setConfirmTarget({ id: row.id, isReply: row.isReply })}
              onRestore={handleRestore}
              onPurge={handlePurge}
              onApprove={handleApprove}
            />
          );
        })}
      </div>
      <Pagination total={comments.total} page={cpage} onPage={onPage} param="cpage" />
      <ConfirmDialog
        open={confirmTarget !== null}
        title={confirmTarget?.isReply ? "删除回复" : "删除评论"}
        text="删除后原文保留删除标记，7 天后彻底清除；游客不可见。"
        onConfirm={handleDelete}
        onClose={() => setConfirmTarget(null)}
        busy={busy}
      />
    </>
  );
}

function CommentRow({
  c,
  isReply,
  parentTopId,
  admin,
  no,
  noOf,
  postId,
  ownerName,
  replyTargetId,
  busy,
  onReply,
  onPostedReply,
  onCancelReply,
  onDelete,
  onRestore,
  onPurge,
  onApprove,
}: {
  c: Comment;
  isReply: boolean;
  /** 所属一级评论 id（嵌套回复挂到顶层评论下） */
  parentTopId: number;
  admin: boolean;
  /** 顺序标记（顶级 #N；回复 #N.M） */
  no: string;
  /** id → 顺序标记 查找（「回复 #N.M」引用实际被回复的那条） */
  noOf: (id: number) => string;
  postId: number;
  ownerName: string;
  /** 就地展开回复框的评论 id（点击「回复」的那一行；回复挂到顶级评论 parentTopId） */
  replyTargetId: number | null;
  /** 恢复/审核请求进行中（禁用相关按钮防双击） */
  busy: boolean;
  onReply: (commentId: number, name: string) => void;
  /** 内嵌回复框发表（isReply 恒 true） */
  onPostedReply: (isReply: boolean) => void;
  onCancelReply: () => void;
  onDelete: (target: { id: number; isReply: boolean }) => void;
  onRestore: (id: number) => void;
  onPurge: (id: number) => Promise<boolean>;
  onApprove: (id: number) => void;
}) {
  const deleted = c.deletedAt !== null;
  const { site } = useSite();
  const replyOpen = replyTargetId === c.id;
  // 回复引用标签：优先直接回复目标（replyToId），旧数据回退顶级评论
  const replyTargetNo = isReply ? noOf(c.replyToId ?? c.parentId ?? parentTopId) : null;
  // 站长评论/回复一律用站点 logo 当头像；游客用 Gravatar
  const logoUrl = site?.logoUrl ?? null;
  // v10：站长评论/回复在名称后显示「站长标识」胶囊（设置页可改）
  const ownerTag = site?.ownerTag || "站长";
  const nameEl = c.website ? (
    <a className="c-name" href={c.website} target="_blank" rel="nofollow noopener noreferrer">
      {c.name}
    </a>
  ) : (
    <span className="c-name">{c.name}</span>
  );
  const ownerTagEl = c.isAdmin ? <span className="c-tag">{ownerTag}</span> : null;
  const avatar = (
    <Avatar
      name={c.name}
      avatarUrl={c.isAdmin ? logoUrl : c.avatarUrl}
      size={isReply ? 28 : 36}
      variant={c.isAdmin ? "solid" : "letter"}
    />
  );
  return (
    <div className={`comment ${deleted ? "deleted" : ""}`}>
      {c.website ? (
        <a className="gravatar-link" href={c.website} target="_blank" rel="nofollow noopener noreferrer">
          {avatar}
        </a>
      ) : (
        avatar
      )}
      <div className="c-body">
        <div className="c-meta">
          <span className="c-meta-left">
            {nameEl}
            {ownerTagEl}
            <span className="tree-no">{no}</span>
            {isReply && <span className="tree-reply-to">回复 {replyTargetNo}</span>}
          </span>
          {admin && !deleted && (
            <button className="c-del" disabled={busy} onClick={() => onDelete({ id: c.id, isReply })}>
              <IconX />
              删除
            </button>
          )}
          <span className="c-time">
            <TimeAgo ts={c.createdAt} />
          </span>
        </div>
        <div className="c-text">
          <PlainText text={c.md} />
        </div>
        <div className="c-foot">
          {deleted ? (
            <div aria-busy={busy} style={busy ? { opacity: 0.5, pointerEvents: "none" } : undefined}>
              <DeletedBadge
                deletedAt={c.deletedAt ?? ""}
                onRestore={() => onRestore(c.id)}
                onPurge={() => onPurge(c.id)}
              />
            </div>
          ) : (
            <>
              <button className="c-reply" onClick={() => onReply(c.id, c.name)}>
                回复
              </button>
              {admin && !c.approved && (
                <button className="c-approve" disabled={busy} onClick={() => onApprove(c.id)}>
                  未审核
                </button>
              )}
            </>
          )}
        </div>
        {/* 就地回复框：回复目标为被点击的那条评论 c.id（服务器挂到顶级评论） */}
        {replyOpen && !deleted && (
          <div className="inline-reply">
            <CommentForm
              postId={postId}
              admin={admin}
              ownerName={ownerName}
              inline
              autoFocus
              initialReplyTo={{ name: c.name, parentId: c.id }}
              onPosted={onPostedReply}
              onCancel={onCancelReply}
            />
          </div>
        )}
        {!isReply && c.replies.length > 0 && (
          <div className="tree-children">
            {c.replies.map((r, j) => {
              const replyNo = `${no}.${j + 1}`;
              return (
                <CommentRow
                  key={r.id}
                  c={r}
                  isReply
                  parentTopId={parentTopId}
                  admin={admin}
                  no={replyNo}
                  noOf={noOf}
                  postId={postId}
                  ownerName={ownerName}
                  replyTargetId={replyTargetId}
                  busy={busy}
                  onReply={onReply}
                  onPostedReply={onPostedReply}
                  onCancelReply={onCancelReply}
                  onDelete={onDelete}
                  onRestore={onRestore}
                  onPurge={onPurge}
                  onApprove={onApprove}
                />
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
