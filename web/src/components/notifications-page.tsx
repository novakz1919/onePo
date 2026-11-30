"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { IconComment, IconHeart, IconReply } from "@/components/icons";
import { LockedPage } from "@/components/locked-page";
import { Pagination } from "@/components/pagination";
import { TimeAgo } from "@/components/time-ago";
import { toast } from "@/components/toast";
import { apiGet, apiPost, type NotificationItem, type PageData } from "@/hooks/api";
import { useAdmin } from "@/hooks/use-admin";
import { useSite } from "@/hooks/use-site";

function isToday(ts: string): boolean {
  return new Date(ts).toDateString() === new Date().toDateString();
}

/* 通知页（照原型 renderNotifications）：按天分组「今天/更早」、未读点、进入页面即全部标已读。 */
export function NotificationsPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { admin } = useAdmin();
  const { refreshUnread } = useSite();
  const [items, setItems] = useState<NotificationItem[] | null>(null);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const bootRef = useRef(false);

  const load = useCallback(
    async (p: number, markRead: boolean) => {
      try {
        let d = await apiGet<PageData<NotificationItem>>(`/api/admin/notifications?page=${p}`);
        // 页码越界（通知被删导致的页数收缩）：退回最后一页
        if (d.items.length === 0 && d.totalPages > 0 && p > d.totalPages) {
          d = await apiGet<PageData<NotificationItem>>(`/api/admin/notifications?page=${d.totalPages}`);
        }
        setItems(d.items);
        setTotal(d.total);
        setPage(d.page);
        if (d.page > 1) router.replace(`/notifications?p=${d.page}`, { scroll: false });
        else router.replace("/notifications", { scroll: false });
        if (markRead) {
          // 进入页面即全部标已读
          try {
            await apiPost("/api/admin/notifications/read");
          } catch {
            /* 错误 toast 已由 api 层处理 */
          }
          setItems((prev) => (prev ? prev.map((n) => ({ ...n, unread: false })) : prev));
          refreshUnread();
        }
      } catch {
        /* 错误 toast 已由 api 层处理 */
      }
    },
    [router, refreshUnread]
  );

  useEffect(() => {
    if (admin === null || bootRef.current) return;
    if (!admin) return;
    bootRef.current = true;
    const np = parseInt(searchParams.get("p") ?? searchParams.get("np") ?? "1", 10);
    load(Number.isFinite(np) && np > 0 ? np : 1, true);
  }, [admin, load, searchParams]);

  async function markAllRead() {
    try {
      await apiPost("/api/admin/notifications/read");
      toast("已全部标为已读");
      setItems((prev) => (prev ? prev.map((n) => ({ ...n, unread: false })) : prev));
      refreshUnread();
    } catch {
      /* 错误 toast 已由 api 层处理 */
    }
  }

  if (admin === false) {
    return <LockedPage title="登录后查看通知" text="通知包含对你帖子的新评论、新点赞与回复" />;
  }
  if (!items) return null;

  const hasUnread = items.some((n) => n.unread);
  const today = items.filter((n) => isToday(n.createdAt));
  const earlier = items.filter((n) => !isToday(n.createdAt));

  const renderRow = (n: NotificationItem) => {
    const icon = n.type === "like" ? <IconHeart /> : n.type === "reply" ? <IconReply /> : <IconComment />;
    let line: ReactNode;
    if (n.type === "like") {
      line = n.actorName ? (
        <>
          <b>{n.actorName}</b> 赞了你的帖子
        </>
      ) : (
        <>有人赞了你的帖子</>
      );
    } else if (n.type === "comment") {
      line = (
        <>
          <b>{n.actorName ?? "访客"}</b> 评论了你的帖子
        </>
      );
    } else if (n.type === "message") {
      line = (
        <>
          <b>{n.actorName ?? "访客"}</b> 在留言板留言了（待审核）
        </>
      );
    } else {
      line = (
        <>
          <b>{n.actorName ?? "访客"}</b> 回复了你
        </>
      );
    }
    const target = n.type === "message" ? "/guestbook" : `/post/${n.postId}`;
    return (
      <div
        key={n.id}
        className="notif"
        role="button"
        tabIndex={0}
        onClick={() => router.push(target)}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            router.push(target);
          }
        }}
      >
        <div className={`notif-icon ${n.type === "like" ? "like" : ""}`}>{icon}</div>
        <div className="notif-body">
          <div className="notif-line">{line}</div>
          {n.snippet && <div className="notif-excerpt">{n.snippet}</div>}
        </div>
        <div className="notif-right">
          <div className="notif-time">
            <TimeAgo ts={n.createdAt} />
          </div>
          {n.unread && <span className="unread-dot" />}
        </div>
      </div>
    );
  };

  return (
    <>
      <div className="page-head">
        <h1 className="page-title">通知</h1>
        <button
          className="btn-ghost"
          disabled={!hasUnread}
          style={hasUnread ? undefined : { opacity: 0.4, cursor: "default" }}
          onClick={markAllRead}
        >
          全部标为已读
        </button>
      </div>
      <div className="notif-group-label">今天</div>
      {today.length ? today.map(renderRow) : <div className="aux" style={{ padding: "12px 4px" }}>暂无</div>}
      <div className="notif-group-label">更早</div>
      {earlier.length ? earlier.map(renderRow) : <div className="aux" style={{ padding: "12px 4px" }}>暂无</div>}
      <Pagination total={total} page={page} onPage={(n) => load(n, false)} />
    </>
  );
}
