"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { IconComment, IconReply } from "@/components/icons";
import { LockedPage } from "@/components/locked-page";
import { Pagination } from "@/components/pagination";
import { TimeAgo } from "@/components/time-ago";
import { toast } from "@/components/toast";
import { apiDelete, apiGet, apiPost, type ModerationItem, type PageData } from "@/hooks/api";
import { useAdmin } from "@/hooks/use-admin";

/* 评论管理（设置子页）：评论 + 留言 + 回复统一列表（含软删）。
   未审核徽标：该条目未审核且该游客名下无任何已通过条目（该游客任意一条审核通过后不再展示）。
   操作复用既有端点：通过/删除/恢复按来源路由到 comments 或 messages。 */

type Filter = "all" | "pending" | "deleted";

const FILTERS: Array<{ key: Filter; label: string }> = [
  { key: "all", label: "全部" },
  { key: "pending", label: "待审核" },
  { key: "deleted", label: "已删除" },
];

export function ModerationPage() {
  const { admin } = useAdmin();
  const [items, setItems] = useState<ModerationItem[] | null>(null);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [filter, setFilter] = useState<Filter>("all");
  const [busyId, setBusyId] = useState<number | null>(null);
  const bootRef = useRef(false);

  const load = useCallback(
    async (p: number, f: Filter) => {
      try {
        const d = await apiGet<PageData<ModerationItem>>(
          `/api/admin/moderation?page=${p}&filter=${f}`,
        );
        setItems(d.items);
        setTotal(d.total);
        setPage(d.page);
      } catch {
        /* 错误 toast 已由 api 层处理 */
      }
    },
    []
  );

  useEffect(() => {
    if (admin !== true || bootRef.current) return;
    bootRef.current = true;
    void load(1, filter);
  }, [admin, filter, load]);

  function switchFilter(f: Filter) {
    setFilter(f);
    void load(1, f);
  }

  const actionUrl = (item: ModerationItem, action: "approve" | "delete" | "restore"): string => {
    const base = item.source === "comment" ? `/api/admin/comments/${item.id}` : `/api/admin/messages/${item.id}`;
    return action === "delete" ? base : `${base}/${action}`;
  };

  async function runAction(item: ModerationItem, action: "approve" | "delete" | "restore") {
    if (busyId !== null) return;
    setBusyId(item.id);
    try {
      if (action === "approve") await apiPost(actionUrl(item, "approve"));
      else if (action === "restore") await apiPost(actionUrl(item, "restore"));
      else await apiDelete(actionUrl(item, "delete"));
      toast(action === "approve" ? "已审核通过" : action === "restore" ? "已恢复" : "已删除");
      void load(page, filter);
    } catch {
      /* 错误 toast 已由 api 层处理 */
    } finally {
      setBusyId(null);
    }
  }

  if (admin === false) {
    return <LockedPage title="登录后管理评论" text="评论管理仅站长可用" />;
  }
  if (!items) {
    return (
      <>
        <div className="page-head">
          <h1 className="page-title">评论管理</h1>
        </div>
        <div className="aux">加载中…</div>
      </>
    );
  }

  return (
    <>
      <div className="page-head">
        <h1 className="page-title">评论管理</h1>
      </div>
      <div className="seg moderation-tabs">
        {FILTERS.map((f) => (
          <button
            key={f.key}
            className={filter === f.key ? "on" : ""}
            aria-pressed={filter === f.key}
            onClick={() => switchFilter(f.key)}
          >
            {f.label}
          </button>
        ))}
      </div>
      {items.length === 0 ? (
        <div className="set-card">
          <p className="aux">暂无内容</p>
        </div>
      ) : (
        <div className="mod-list">
          {items.map((item) => (
            <div key={`${item.source}-${item.id}`} className="mod-row">
              <div className="mod-head">
                <span className={`mod-type ${item.source}`}>
                  {item.isReply ? <IconReply /> : <IconComment />}
                  {item.source === "comment" ? (item.isReply ? "回复" : "评论") : item.isReply ? "留言回复" : "留言"}
                </span>
                <span className="mod-name">{item.name}</span>
                {item.isAdmin && <span className="mod-tag">站长</span>}
                {item.pendingBadge && <span className="mod-badge">未审核</span>}
                {item.deleted && <span className="mod-badge mod-badge-del">已删除</span>}
                {!item.approved && !item.deleted && !item.pendingBadge && <span className="mod-badge mod-badge-muted">未通过</span>}
                <span className="mod-time">
                  <TimeAgo ts={item.createdAt} />
                </span>
              </div>
              <div className="mod-body">
                {item.source === "comment" && item.postId !== null ? (
                  <Link className="mod-post" href={`/post/${item.postId}`}>
                    {item.postTitle || `帖子 #${item.postId}`}
                  </Link>
                ) : (
                  <Link className="mod-post" href="/guestbook">
                    留言板
                  </Link>
                )}
                {item.isReply && item.replyToName && <span className="mod-replyto">回复 @{item.replyToName}</span>}
                <span className="mod-md">{item.md.slice(0, 140)}{item.md.length > 140 ? "…" : ""}</span>
              </div>
              <div className="mod-meta">
                <span className="aux">游客：{item.visitorKey || "未留邮箱且旧数据"}</span>
              </div>
              <div className="mod-actions">
                {!item.approved && !item.deleted && (
                  <button className="c-approve" disabled={busyId === item.id} onClick={() => runAction(item, "approve")}>
                    通过
                  </button>
                )}
                {!item.deleted && (
                  <button className="btn-ghost" disabled={busyId === item.id} onClick={() => runAction(item, "delete")}>
                    删除
                  </button>
                )}
                {item.deleted && (
                  <button className="btn-ghost" disabled={busyId === item.id} onClick={() => runAction(item, "restore")}>
                    恢复
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
      <Pagination total={total} page={page} onPage={(n) => void load(n, filter)} />
      <div className="aux" style={{ marginTop: 12 }}>
        未留邮箱的游客以浏览器指纹区分；删除为软删（7 天后彻底清除）；某游客名下条目全部删除后，再次发言需重新审核。
      </div>
    </>
  );
}
