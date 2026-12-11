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
import { TurnstileModal } from "@/components/turnstile-gate";
import { EmailVerifyModal } from "@/components/email-verify-modal";
import { DEFAULT_AVATAR_PATH } from "@/lib/default-avatar";
import { loadVisitor, rememberVisitor, validateVisitor } from "@/components/visitor";
import {
  apiDelete,
  apiGet,
  apiPatch,
  apiPost,
  ApiError,
  PAGE_SIZE,
  type Message,
  type PageData,
  type PublicSite,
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

  /** 立即彻底删除（跳过 7 天窗口）：回复随父留言一并删除，不可恢复 */
  async function handlePurge(id: number): Promise<boolean> {
    if (rowBusy !== null) return false;
    setRowBusy(id);
    try {
      await apiDelete(`/api/admin/messages/${id}/purge`);
      toast("已彻底删除");
      await load(pageRef.current);
      return true;
    } catch {
      /* 错误 toast 已由 api 层处理 */
      return false;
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
          const num = (page - 1) * PAGE_SIZE + i + 1;
          return (
            <GuestbookMessage
              key={m.id}
              m={m}
              num={num}
              isAdmin={isAdmin}
              rowBusy={rowBusy}
              site={site}
              replyTarget={replyTarget}
              onDelete={setConfirmTarget}
              onApprove={handleApprove}
              onRestore={handleRestore}
              onPurge={handlePurge}
              onReply={setReplyTarget}
              onReplyPosted={handleReplyPosted}
              onSetReplyTarget={setReplyTarget}
            />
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

interface GuestbookMessageProps {
  m: Message;
  /** 顶级顺序标记 #N（页内序号） */
  num: number;
  isAdmin: boolean;
  rowBusy: number | null;
  site: PublicSite | null;
  replyTarget: Message | null;
  onDelete: (m: Message) => void;
  onApprove: (m: Message) => void;
  onRestore: (id: number) => void;
  onPurge: (id: number) => Promise<boolean>;
  onReply: (m: Message) => void;
  onReplyPosted: () => void;
  onSetReplyTarget: (m: Message | null) => void;
}

/** 顶级留言：游客留网址时头像/昵称链到其站点；正文 + 操作（未审核/删除/恢复/回复）+ 平铺回复 */
function GuestbookMessage({
  m,
  num,
  isAdmin,
  rowBusy,
  site,
  replyTarget,
  onDelete,
  onApprove,
  onRestore,
  onPurge,
  onReply,
  onReplyPosted,
  onSetReplyTarget,
}: GuestbookMessageProps) {
  const deleted = m.deletedAt !== null;
  const avatar = (
    <Avatar
      name={m.name}
      avatarUrl={m.isAdmin ? site?.logoUrl ?? null : m.avatarUrl}
      size={36}
      variant={m.isAdmin ? "solid" : "letter"}
    />
  );
  // id → 顺序标记（顶级 #N；回复 #N.M），供「回复 #N.M」引用标签查找
  const noMap = new Map<number, string>([[m.id, `#${num}`]]);
  m.replies.forEach((r, j) => noMap.set(r.id, `#${num}.${j + 1}`));
  const noOf = (id: number) => noMap.get(id) ?? `#${num}`;
  return (
    <div className={`comment ${deleted ? "deleted" : ""}`}>
      {m.website && !m.isAdmin ? (
        <a className="gravatar-link" href={m.website} target="_blank" rel="nofollow noopener noreferrer">
          {avatar}
        </a>
      ) : (
        avatar
      )}
      <div className="c-body">
        <div className="c-meta">
          <span className="c-meta-left">
            {m.website && !m.isAdmin ? (
              <a className="c-name" href={m.website} target="_blank" rel="nofollow noopener noreferrer">
                {m.name}
              </a>
            ) : (
              <span className="c-name">{m.name}</span>
            )}
            {m.isAdmin && <span className="c-tag">{site?.ownerTag || "站长"}</span>}
            <span className="tree-no">#{num}</span>
          </span>
          {isAdmin && !deleted && (
            <button className="c-del" disabled={rowBusy !== null} onClick={() => onDelete(m)}>
              <IconX />
              删除
            </button>
          )}
          <span className="c-time">
            <TimeAgo ts={m.createdAt} />
          </span>
        </div>
        <div className="c-text">
          <PlainText text={m.md} />
        </div>
        <div className="c-foot">
          {deleted ? (
            <div
              aria-busy={rowBusy !== null}
              style={rowBusy !== null ? { opacity: 0.5, pointerEvents: "none" } : undefined}
            >
              <DeletedBadge
                deletedAt={m.deletedAt ?? ""}
                onRestore={() => onRestore(m.id)}
                onPurge={() => onPurge(m.id)}
              />
            </div>
          ) : (
            <>
              {!m.approved && (
                <button className="c-approve" disabled={rowBusy !== null} onClick={() => onApprove(m)}>
                  未审核
                </button>
              )}
              <button className="c-reply" disabled={rowBusy !== null} onClick={() => onReply(m)} title="回复这条留言">
                <IconReply />
                回复
              </button>
            </>
          )}
        </div>
        {/* 就地回复框：游客与站长均可；回复目标为被点击的那条（服务器挂到所属顶级留言） */}
        {replyTarget?.id === m.id && (
          <div className="inline-reply">
            <CommentForm
              postId={0}
              admin={isAdmin}
              ownerName={site?.ownerName ?? "站长"}
              variant="message"
              inline
              autoFocus
              initialReplyTo={{ name: m.name, parentId: m.id }}
              onPosted={onReplyPosted}
              onCancel={() => onSetReplyTarget(null)}
            />
          </div>
        )}
        {m.replies.length > 0 && (
          <div className="tree-children">
            {m.replies.map((r, j) => (
              <GuestbookReply
                key={r.id}
                r={r}
                replyNo={`#${num}.${j + 1}`}
                replyTargetNo={noOf(r.replyToId ?? r.parentId ?? m.id)}
                isAdmin={isAdmin}
                rowBusy={rowBusy}
                site={site}
                replyTarget={replyTarget}
                onDelete={onDelete}
                onApprove={onApprove}
                onRestore={onRestore}
                onPurge={onPurge}
                onReply={onReply}
                onReplyPosted={onReplyPosted}
                onSetReplyTarget={onSetReplyTarget}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

interface GuestbookReplyProps {
  r: Message;
  replyNo: string;
  /** 「回复 #N.M」引用标签：直接回复目标优先，旧数据回退顶级留言 */
  replyTargetNo: string;
  isAdmin: boolean;
  rowBusy: number | null;
  site: PublicSite | null;
  replyTarget: Message | null;
  onDelete: (m: Message) => void;
  onApprove: (m: Message) => void;
  onRestore: (id: number) => void;
  onPurge: (id: number) => Promise<boolean>;
  onReply: (m: Message) => void;
  onReplyPosted: () => void;
  onSetReplyTarget: (m: Message | null) => void;
}

/** 留言回复（平铺在顶级留言下）：更小头像 + 回复引用标签 */
function GuestbookReply({
  r,
  replyNo,
  replyTargetNo,
  isAdmin,
  rowBusy,
  site,
  replyTarget,
  onDelete,
  onApprove,
  onRestore,
  onPurge,
  onReply,
  onReplyPosted,
  onSetReplyTarget,
}: GuestbookReplyProps) {
  const rDeleted = r.deletedAt !== null;
  return (
    <div className={`comment ${rDeleted ? "deleted" : ""}`}>
      <Avatar
        name={r.name}
        avatarUrl={r.isAdmin ? site?.logoUrl ?? null : r.avatarUrl}
        size={28}
        variant={r.isAdmin ? "solid" : "letter"}
      />
      <div className="c-body">
        <div className="c-meta">
          <span className="c-meta-left">
            <span className="c-name">{r.name}</span>
            {r.isAdmin && <span className="c-tag">{site?.ownerTag || "站长"}</span>}
            <span className="tree-no">{replyNo}</span>
            <span className="tree-reply-to">回复 {replyTargetNo}</span>
          </span>
          {isAdmin && !rDeleted && (
            <button className="c-del" disabled={rowBusy !== null} onClick={() => onDelete(r)}>
              <IconX />
              删除
            </button>
          )}
          <span className="c-time">
            <TimeAgo ts={r.createdAt} />
          </span>
        </div>
        <div className="c-text">
          <PlainText text={r.md} />
        </div>
        <div className="c-foot">
          {rDeleted ? (
            <div
              aria-busy={rowBusy !== null}
              style={rowBusy !== null ? { opacity: 0.5, pointerEvents: "none" } : undefined}
            >
              <DeletedBadge
                deletedAt={r.deletedAt ?? ""}
                onRestore={() => onRestore(r.id)}
                onPurge={() => onPurge(r.id)}
              />
            </div>
          ) : (
            <>
              {isAdmin && !r.approved && (
                <button className="c-approve" disabled={rowBusy !== null} onClick={() => onApprove(r)}>
                  未审核
                </button>
              )}
              <button className="c-reply" disabled={rowBusy !== null} onClick={() => onReply(r)} title="回复这条回复">
                <IconReply />
                回复
              </button>
            </>
          )}
        </div>
        {/* 就地回复框：回复目标为被点击的那条回复（服务器挂到所属顶级留言） */}
        {replyTarget?.id === r.id && (
          <div className="inline-reply">
            <CommentForm
              postId={0}
              admin={isAdmin}
              ownerName={site?.ownerName ?? "站长"}
              variant="message"
              inline
              autoFocus
              initialReplyTo={{ name: r.name, parentId: r.id }}
              onPosted={onReplyPosted}
              onCancel={() => onSetReplyTarget(null)}
            />
          </div>
        )}
      </div>
    </div>
  );
}

/* 留言表单（照原型 #gbSubmit 区块）：昵称（必填）/ 邮箱（必填）/ 网址（选填）。
   邮箱所有权验证（SEC-001 整改）与评论表单一致：直接提交，由服务端返回 403 错误码决定弹哪个窗
   —— code=email_unverified → 邮箱验证窗（验证码）；code=turnstile_required → 人机验证窗
   （仅站点未配 SMTP、无法发验证码时的降级路径）。 */
function GuestbookForm({ post }: { post: () => void }) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [website, setWebsite] = useState("");
  const [text, setText] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [verifyOpen, setVerifyOpen] = useState(false);
  const [emailVerifyOpen, setEmailVerifyOpen] = useState(false);
  const { site } = useSite();
  const turnstileKey = site?.turnstileSiteKey ?? "";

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
        // 已验证邮箱且该邮箱名下有已通过内容 → 自动展示；其余待审核
        toast(r.approved ? "留言已发布" : "留言已提交，审核通过后展示");
        setText("");
        post();
      } catch (e) {
        if (e instanceof ApiError) {
          if (e.code === "turnstile_required") {
            if (turnstileKey) {
              setVerifyOpen(true);
            } else {
              // 连 TURNSTILE_SITE_KEY 都没配：弹窗渲染不出来，必须给出可诊断的提示，否则点了没反应
              setErr("站点未配置人机验证，暂时无法留言，请联系站长");
            }
          } else if (e.code === "email_unverified") {
            setEmailVerifyOpen(true);
          }
        }
        /* 其余错误 toast 已由 api 层处理 */
      } finally {
        setBusy(false);
      }
    },
    [email, name, post, text, turnstileKey, website]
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
    await doSubmit(null);
  }

  return (
    <div className="comment-composer" style={{ marginBottom: 0 }}>
      <Avatar name={name || "匿"} avatarUrl={DEFAULT_AVATAR_PATH} size={36} />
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
            placeholder="邮箱 *"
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
          {/* tabIndex：让「验证邮箱所有权」说明在触屏/键盘下也能展开（.hint:focus-within 已有样式） */}
          <span className="hint" tabIndex={0} aria-label="留言须知">
            <IconInfo className="hint-icon" />
            <span className="hint-tip">
              <ul>
                <li>邮箱仅用于通知、获取 Gravatar 头像和反垃圾评论。</li>
                <li>验证邮箱所有权以避免被假冒发评。</li>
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
      {emailVerifyOpen && (
        <EmailVerifyModal
          email={email.trim()}
          siteKey={turnstileKey}
          onVerified={() => {
            setEmailVerifyOpen(false);
            void doSubmit(null);
          }}
          onClose={() => setEmailVerifyOpen(false)}
        />
      )}
    </div>
  );
}
