"use client";

import { useCallback, useEffect, useRef, useState, type ChangeEvent } from "react";
import { useRouter } from "next/navigation";
import { Avatar } from "@/components/avatar";
import { CommentForm } from "@/components/comment-form";
import { DeletedBadge } from "@/components/deleted-badge";
import { IconInfo, IconReply, IconX } from "@/components/icons";
import { PlainText } from "@/components/plain-text";
import { TimeAgo } from "@/components/time-ago";
import { Pagination } from "@/components/pagination";
import { ConfirmDialog, EditModal } from "@/components/modal";
import { Page404 } from "@/components/page-404";
import { toast } from "@/components/toast";
import { markTsOk, tsOkRecently, TurnstileModal } from "@/components/turnstile-gate";
import { loadVisitor, rememberVisitor, validateVisitor, gravatarPreviewUrl } from "@/components/visitor";
import {
  apiDelete,
  apiGet,
  apiPatch,
  apiPost,
  ApiError,
  PAGE_SIZE,
  type Message,
  type PageData,
} from "@/hooks/api";
import { useAdmin } from "@/hooks/use-admin";
import { useSite } from "@/hooks/use-site";

/* 留言板（照原型 renderGuestbook）：副标题 + 站长编辑说明、游客表单（弹窗人机验证）、10/页。
   站长态：每条留言可「未审核→通过」「删除」；每条留言下平铺站长回复，「回复」按钮弹窗回复。 */
export function GuestbookPage({
  initial,
  initialPage,
}: {
  initial: PageData<Message> | null;
  initialPage: number;
}) {
  const router = useRouter();
  const { admin } = useAdmin();
  const { site, refreshSite } = useSite();
  const [data, setData] = useState<PageData<Message> | null>(initial);
  const [page, setPage] = useState(initialPage);
  const [confirmTarget, setConfirmTarget] = useState<Message | null>(null);
  /** 就地回复目标（点击「回复」的留言；复用评论框内嵌打开） */
  const [replyTarget, setReplyTarget] = useState<Message | null>(null);
  const [introOpen, setIntroOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  /** 恢复/审核请求进行中的留言 id（防双击） */
  const [rowBusy, setRowBusy] = useState<number | null>(null);
  const dataRef = useRef(data);
  const pageRef = useRef(page);
  const adminRef = useRef(false);
  const bootRef = useRef(false);

  dataRef.current = data;
  pageRef.current = page;
  adminRef.current = admin === true;

  const isAdmin = admin === true;

  const load = useCallback(
    async (p: number) => {
      const base = adminRef.current ? "/api/admin" : "/api/public";
      const get = (pg: number) => apiGet<PageData<Message>>(`${base}/messages?page=${pg}`);
      try {
        let d = await get(p);
        if (d.items.length === 0 && d.totalPages > 0 && p > 1) {
          d = await get(Math.max(1, d.totalPages));
        }
        setData(d);
        setPage(d.page);
        if (d.page > 1) router.replace(`/guestbook?gp=${d.page}`, { scroll: false });
        else router.replace("/guestbook", { scroll: false });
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
    if (admin) load(cur);
    else if (!dataRef.current) load(cur);
  }, [admin, load]);

  async function handleDelete() {
    if (!confirmTarget) return;
    setBusy(true);
    try {
      await apiDelete(`/api/admin/messages/${confirmTarget.id}`);
      toast("留言已删除（7 天后彻底清除）");
      setConfirmTarget(null);
      await load(pageRef.current);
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
      await apiPost(`/api/admin/messages/${id}/restore`);
      toast("已恢复");
      await load(pageRef.current);
    } catch {
      /* 错误 toast 已由 api 层处理 */
    } finally {
      setRowBusy(null);
    }
  }

  async function handleApprove(m: Message) {
    if (rowBusy !== null) return;
    setRowBusy(m.id);
    try {
      await apiPost(`/api/admin/messages/${m.id}/approve`);
      toast("已审核通过");
      await load(pageRef.current);
    } catch {
      /* 错误 toast 已由 api 层处理 */
    } finally {
      setRowBusy(null);
    }
  }

  async function handleReplyPosted() {
    setReplyTarget(null);
    await load(pageRef.current);
  }

  async function saveIntro(text: string) {
    try {
      await apiPatch("/api/admin/site", { guestbookIntro: text });
      toast("留言板说明已更新");
      setIntroOpen(false);
      refreshSite();
    } catch {
      /* 错误 toast 已由 api 层处理 */
    }
  }

  if (admin !== null && !isAdmin && !data) return <Page404 />;
  if (!data) return null;

  const intro = site?.guestbookIntro ?? "";

  return (
    <>
      <div className="page-head">
        <div>
          <h1 className="page-title">留言板</h1>
          {intro && (
            <p className="aux" style={{ marginTop: 4 }}>
              {intro}
            </p>
          )}
        </div>
        {isAdmin && (
          <button className="btn-ghost" onClick={() => setIntroOpen(true)}>
            编辑说明
          </button>
        )}
      </div>
      {/* 留言表单仅对游客展示：站长态不渲染（含人机验证脚本不加载） */}
      {!isAdmin && (
        <div className="set-card">
          <GuestbookForm post={() => load(Math.max(1, dataRef.current?.totalPages ?? 1))} />
        </div>
      )}
      <div>
        {data.items.map((m, i) => {
          const deleted = m.deletedAt !== null;
          const num = (page - 1) * PAGE_SIZE + i + 1;
          const avatar = (
            <Avatar
              name={m.name}
              avatarUrl={m.isAdmin ? site?.logoUrl ?? null : m.avatarUrl}
              size={36}
              variant={m.isAdmin ? "solid" : "letter"}
            />
          );
          return (
            <div className={`gb-item ${deleted ? "deleted" : ""}`} key={m.id}>
              {m.website && !m.isAdmin ? (
                <a className="gravatar-link" href={m.website} target="_blank" rel="nofollow noopener noreferrer">
                  {avatar}
                </a>
              ) : (
                avatar
              )}
              <div className="gb-main">
                <div className="c-body">
                  <div className="c-meta">
                    {m.website && !m.isAdmin ? (
                      <a className="c-name" href={m.website} target="_blank" rel="nofollow noopener noreferrer">
                        {m.name}
                      </a>
                    ) : (
                      <span className="c-name">{m.name}</span>
                    )}
                    <span className="tree-no">#{num}</span>
                    <span className="c-time">
                      <TimeAgo ts={m.createdAt} />
                    </span>
                  </div>
                  <div className="c-text">
                    <PlainText text={m.md} />
                  </div>
                  {deleted && (
                    <div
                      aria-busy={rowBusy !== null}
                      style={rowBusy !== null ? { opacity: 0.5, pointerEvents: "none" } : undefined}
                    >
                      <DeletedBadge deletedAt={m.deletedAt ?? ""} onRestore={() => handleRestore(m.id)} />
                    </div>
                  )}
                </div>
                {/* 就地回复框：复用评论框（站长身份），发表/取消后消失 */}
                {replyTarget?.id === m.id && (
                  <div className="inline-reply">
                    <CommentForm
                      postId={0}
                      admin
                      ownerName={site?.ownerName ?? "站长"}
                      variant="message"
                      inline
                      autoFocus
                      initialReplyTo={{ name: m.name, parentId: m.id }}
                      onPosted={handleReplyPosted}
                      onCancel={() => setReplyTarget(null)}
                    />
                  </div>
                )}
                {m.replies.length > 0 && (
                  <div className="tree-children">
                    {m.replies.map((r, j) => {
                      const rDeleted = r.deletedAt !== null;
                      return (
                        <div className={`comment ${rDeleted ? "deleted" : ""}`} key={r.id}>
                          <Avatar
                            name={r.name}
                            avatarUrl={r.isAdmin ? site?.logoUrl ?? null : r.avatarUrl}
                            size={28}
                            variant={r.isAdmin ? "solid" : "letter"}
                          />
                          <div className="c-body">
                            <div className="c-meta">
                              <span className="c-name">{r.name}</span>
                              <span className="tree-no">#{num}.{j + 1}</span>
                              <span className="tree-reply-to">回复 #{num}</span>
                              <span className="c-time">
                                <TimeAgo ts={r.createdAt} />
                              </span>
                            </div>
                            <div className="c-text">
                              <PlainText text={r.md} />
                            </div>
                            {rDeleted && (
                              <div
                                aria-busy={rowBusy !== null}
                                style={rowBusy !== null ? { opacity: 0.5, pointerEvents: "none" } : undefined}
                              >
                                <DeletedBadge deletedAt={r.deletedAt ?? ""} onRestore={() => handleRestore(r.id)} />
                              </div>
                            )}
                          </div>
                          {isAdmin && !rDeleted && (
                            <div className="c-ops" style={{ alignSelf: "flex-start" }}>
                              <button className="c-del" disabled={rowBusy !== null} onClick={() => setConfirmTarget(r)}>
                                <IconX />
                                删除
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
              {isAdmin && !deleted && (
                <div className="c-ops" style={{ alignSelf: "flex-start" }}>
                  {!m.approved && (
                    <button className="c-approve" disabled={rowBusy !== null} onClick={() => handleApprove(m)}>
                      未审核
                    </button>
                  )}
                  <button
                    className="c-reply"
                    disabled={rowBusy !== null}
                    onClick={() => setReplyTarget(m)}
                    title="回复这条留言"
                  >
                    <IconReply />
                    回复
                  </button>
                  <button className="c-del" disabled={rowBusy !== null} onClick={() => setConfirmTarget(m)}>
                    <IconX />
                    删除
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>
      <Pagination total={data.total} page={page} onPage={(n) => load(n)} param="gp" />
      <ConfirmDialog
        open={confirmTarget !== null}
        title="删除留言"
        text="删除后原文保留删除标记，7 天后彻底清除；游客不可见。"
        onConfirm={handleDelete}
        onClose={() => setConfirmTarget(null)}
        busy={busy}
      />
      <EditModal
        open={introOpen}
        title="编辑留言板说明"
        initial={intro}
        onSubmit={saveIntro}
        onClose={() => setIntroOpen(false)}
        allowEmpty
      />
    </>
  );
}

/* 留言表单（照原型 #gbSubmit 区块）：昵称（必填）/ 邮箱（选填）/ 网址（选填）+ 点提交弹窗人机验证 */
function GuestbookForm({ post }: { post: () => void }) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [website, setWebsite] = useState("");
  const [text, setText] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [verifyOpen, setVerifyOpen] = useState(false);
  const [avatarSeed] = useState(() => Math.random().toString(36).slice(2, 10));
  const { site } = useSite();
  const turnstileKey = site?.turnstileSiteKey ?? "";
  const previewUrl = gravatarPreviewUrl(email, avatarSeed);

  useEffect(() => {
    const v = loadVisitor();
    setName(v.name);
    setEmail(v.email);
    setWebsite(v.website);
  }, []);

  const doSubmit = useCallback(
    async (token: string | null) => {
      setBusy(true);
      try {
        const r = await apiPost<{ approved: boolean }>("/api/public/messages", {
          name: name.trim(),
          email: email.trim(),
          website: website.trim() || undefined,
          md: text.trim(),
          token: token ?? "",
        });
        rememberVisitor(name, email, website);
        markTsOk();
        // 白名单邮箱（曾通过审核）自动展示，其余待审核
        toast(r.approved ? "留言已发布" : "留言已提交，审核通过后展示");
        setText("");
        post();
      } catch (e) {
        if (e instanceof ApiError && e.code === "turnstile_required") {
          setVerifyOpen(true);
        }
        /* 其余错误 toast 已由 api 层处理 */
      } finally {
        setBusy(false);
      }
    },
    [email, name, post, text, website]
  );

  async function submit() {
    const content = text.trim();
    if (!content) return;
    const msg = validateVisitor(name, email, website);
    if (msg) {
      setErr(msg);
      return;
    }
    setErr("");
    if (!turnstileKey || tsOkRecently()) {
      await doSubmit(null);
      return;
    }
    setVerifyOpen(true);
  }

  return (
    <div className="comment-composer" style={{ marginBottom: 0 }}>
      <Avatar name={name || "匿"} avatarUrl={previewUrl} size={36} />
      <div className="cc-body">
        <div className="cc-row">
          <input
            className={err ? "invalid" : undefined}
            placeholder="昵称 *"
            maxLength={50}
            value={name}
            onChange={(e: ChangeEvent<HTMLInputElement>) => setName(e.target.value)}
          />
          <input
            className={err ? "invalid" : undefined}
            type="email"
            placeholder="邮箱（选填）"
            maxLength={100}
            value={email}
            onChange={(e: ChangeEvent<HTMLInputElement>) => setEmail(e.target.value)}
          />
          <input
            type="url"
            placeholder="网址（选填）"
            maxLength={200}
            value={website}
            onChange={(e: ChangeEvent<HTMLInputElement>) => setWebsite(e.target.value)}
          />
        </div>
        {err && <div className="field-err">{err}</div>}
        <textarea
          placeholder="说点什么…"
          maxLength={500}
          value={text}
          onChange={(e: ChangeEvent<HTMLTextAreaElement>) => setText(e.target.value)}
        />
        <div className="cc-foot">
          <span className="hint">
            <IconInfo className="hint-icon" />
            <span className="hint-tip">
              <ul>
                <li>邮箱仅用于获取头像（gravatar）和进行通知，不公开展示</li>
              </ul>
            </span>
          </span>
          <span className="aux" style={{ marginLeft: "auto" }}>
            {text.length}/500
          </span>
          <button className="btn-primary" onClick={submit} disabled={busy}>
            留言
          </button>
        </div>
      </div>
      {verifyOpen && turnstileKey && (
        <TurnstileModal
          siteKey={turnstileKey}
          onDone={(token) => {
            setVerifyOpen(false);
            if (token) void doSubmit(token);
          }}
        />
      )}
    </div>
  );
}
