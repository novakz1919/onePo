"use client";

import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type ChangeEvent,
} from "react";
import { Avatar } from "@/components/avatar";
import { EmailVerifyModal } from "@/components/email-verify-modal";
import { IconInfo } from "@/components/icons";
import { TurnstileModal } from "@/components/turnstile-gate";
import { toast } from "@/components/toast";
import { loadVisitor, rememberVisitor, validateVisitor } from "@/components/visitor";
import { DEFAULT_AVATAR_PATH } from "@/lib/default-avatar";
import { useSite } from "@/hooks/use-site";
import { apiPost, ApiError } from "@/hooks/api";

export interface CommentFormHandle {
  /** 回复某条一级评论：文本置为 "@昵称 "、parentId 指向该评论并聚焦（照原型 replyto） */
  replyTo: (name: string, parentId: number) => void;
  /** 聚焦评论输入框（详情页评论 pill 点击） */
  focus: () => void;
}

interface CommentFormProps {
  postId: number;
  admin: boolean;
  ownerName: string;
  /** 发表成功后回调；isReply=true 表示本次是回复（页码不变） */
  onPosted: (isReply: boolean) => void;
  /** 留言板模式：站长回复走 /api/admin/messages；游客回复走 /api/public/messages（parentId 挂被回复的留言/回复） */
  variant?: "comment" | "message";
  /** 内嵌回复框（评论/留言列表中就地打开，发表后由父组件卸载） */
  inline?: boolean;
  /** 内嵌框初始回复目标：预填 @昵称 并挂 parentId */
  initialReplyTo?: { name: string; parentId: number } | null;
  /** 内嵌框打开即聚焦 */
  autoFocus?: boolean;
  /** 内嵌框取消按钮（默认回退到 onPosted 关闭） */
  onCancel?: () => void;
}

/* 评论/回复表单（站长「以 {ownerName} 身份评论/回复」无昵称邮箱表单、无人机验证；
   游客为 昵称（必填）/ 邮箱（必填）/ 网址（选填）+ 点发表提交；提示收纳在 ⓘ 图标（悬停浮窗）。
   游客邮箱必须验证所有权（SEC-001 整改）：
   - 未验证且站点已配 SMTP → 服务端 403 code=email_unverified → 弹「验证邮箱」窗口，
     通过后自动用同一条内容重提（Cookie 有效期内免 Turnstile、免验证码）；
   - 未验证且站点未配 SMTP（无法发验证码）→ 服务端降级回 Turnstile（403 turnstile_required）→ 人机验证后提交待审核。
   游客评论提交后待审核，已验证且该邮箱名下有已通过内容时自动通过。
   inline 形态：评论/留言列表中就地打开，发表后父组件卸载。 */
export const CommentForm = forwardRef<CommentFormHandle, CommentFormProps>(function CommentForm(
  {
    postId,
    admin,
    ownerName,
    onPosted,
    variant = "comment",
    inline = false,
    initialReplyTo = null,
    autoFocus = false,
    onCancel,
  },
  ref
) {
  const [text, setText] = useState("");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [website, setWebsite] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [parentId, setParentId] = useState<number | null>(null);
  const [replyToId, setReplyToId] = useState<number | null>(null);
  const [verifyOpen, setVerifyOpen] = useState(false);
  const [emailVerifyOpen, setEmailVerifyOpen] = useState(false);
  const taRef = useRef<HTMLTextAreaElement>(null);
  const bootRef = useRef(false);
  const { site } = useSite();
  const turnstileKey = site?.turnstileSiteKey ?? "";

  useEffect(() => {
    if (bootRef.current) return;
    bootRef.current = true;
    const v = loadVisitor();
    setName(v.name);
    setEmail(v.email);
    setWebsite(v.website);
    if (initialReplyTo) {
      setText(`@${initialReplyTo.name} `);
      setParentId(initialReplyTo.parentId);
      setReplyToId(initialReplyTo.parentId);
    }
    if (autoFocus) taRef.current?.focus();
  }, [initialReplyTo, autoFocus]);

  useImperativeHandle(
    ref,
    () => ({
      replyTo: (n: string, pid: number) => {
        setText(`@${n} `);
        setParentId(pid);
        setReplyToId(pid);
        taRef.current?.focus();
      },
      focus: () => {
        taRef.current?.focus();
        taRef.current?.scrollIntoView({ block: "center" });
      },
    }),
    []
  );

  /** 实际提交（token 仅降级路径用：站点未配 SMTP 时服务端仍要求人机验证） */
  const doSubmit = useCallback(
    async (token: string | null) => {
      setBusy(true);
      const isReply = parentId !== null;
      try {
        if (admin) {
          if (variant === "message") {
            // 站长回复留言：挂到顶级留言下
            await apiPost("/api/admin/messages", { md: text.trim(), parentId });
            toast("回复已发布");
          } else {
            // 站长评论/回复：replyToId 挂树 + 邮件通知被回复者
            await apiPost(`/api/admin/posts/${postId}/comments`, {
              md: text.trim(),
              ...(replyToId !== null ? { replyToId } : {}),
            });
            toast(isReply ? "回复已发布" : "评论已发布");
          }
          setText("");
          setParentId(null);
          setReplyToId(null);
          onPosted(isReply);
        } else {
          if (variant === "message") {
            // 游客回复留言：parentId 指向被回复的留言/回复（服务器校验并挂到所属顶级留言）
            const r = await apiPost<{ approved: boolean }>("/api/public/messages", {
              name: name.trim(),
              email: email.trim(),
              website: website.trim() || undefined,
              md: text.trim(),
              token: token ?? "",
              ...(parentId !== null ? { parentId } : {}),
            });
            rememberVisitor(name, email, website);
            toast(r.approved ? "回复已发布" : "回复已提交，审核通过后展示");
            setText("");
            setParentId(null);
            onPosted(true);
          } else {
            const r = await apiPost<{ approved: boolean }>(`/api/public/posts/${postId}/comments`, {
              name: name.trim(),
              email: email.trim(),
              website: website.trim() || undefined,
              md: text.trim(),
              token: token ?? "",
              parentId: parentId ?? undefined,
            });
            rememberVisitor(name, email, website);
            // 已验证邮箱且名下有已通过内容 → 自动展示；否则待审核
            toast(r.approved ? (isReply ? "回复已发布" : "评论已发布") : "评论已提交，审核通过后展示");
            setText("");
            setParentId(null);
            onPosted(isReply);
          }
        }
      } catch (e) {
        if (e instanceof ApiError && !admin) {
          if (e.code === "turnstile_required") {
            // 站点未配 SMTP 的降级路径：人机验证后重提（服务端强制待审核）
            if (turnstileKey) {
              setVerifyOpen(true);
            } else {
              // 连 TURNSTILE_SITE_KEY 都没配：弹窗渲染不出来，必须给出可诊断的提示，否则点了没反应
              setErr("站点未配置人机验证，暂时无法发表，请联系站长");
            }
          } else if (e.code === "email_unverified") {
            // 邮箱所有权未验证：弹「验证邮箱」窗口，验证通过后自动重提
            setEmailVerifyOpen(true);
          }
        }
        /* 其余错误 toast 已由 api 层处理 */
      } finally {
        setBusy(false);
      }
    },
    [admin, email, name, onPosted, parentId, postId, replyToId, text, turnstileKey, variant, website]
  );

  async function submit() {
    const content = text.trim();
    if (!content) return;
    if (admin) {
      await doSubmit(null);
      return;
    }
    const msg = validateVisitor(name, email, website);
    if (msg) {
      setErr(msg);
      return;
    }
    setErr("");
    // 直接提交，由服务端判定还缺什么（人机验证 / 邮箱验证）：避免前端与站点配置状态不一致时出现死路
    await doSubmit(null);
  }

  /** 人机验证浮窗回调：拿到 token 立即提交；关闭（null）放弃本次提交 */
  const handleVerifyDone = useCallback(
    (token: string | null) => {
      setVerifyOpen(false);
      if (token) {
        void doSubmit(token);
      }
    },
    [doSubmit]
  );

  /** 邮箱验证成功（服务端已下发 7 天 Cookie）：用同一条内容重提 */
  const handleEmailVerified = useCallback(() => {
    setEmailVerifyOpen(false);
    void doSubmit(null);
  }, [doSubmit]);

  const ownerDisp = ownerName || "站长";
  const btnLabel = inline ? "回复" : variant === "message" ? "回复" : "发表评论";

  return (
    <div className="comment-composer">
      {admin ? (
        <Avatar name={ownerDisp} avatarUrl={site?.logoUrl ?? null} size={36} variant="solid" />
      ) : (
        <Avatar name={name || "匿"} avatarUrl={DEFAULT_AVATAR_PATH} size={36} />
      )}
      <div className="cc-body">
        {admin ? (
          <div className="aux" style={{ marginBottom: 8 }}>
            以 {ownerDisp} 身份{inline ? "回复" : "评论"}
          </div>
        ) : (
          <>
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
          </>
        )}
        <textarea
          ref={taRef}
          placeholder={inline ? "写下回复…" : "写下你的评论…"}
          maxLength={300}
          value={text}
          onChange={(e: ChangeEvent<HTMLTextAreaElement>) => setText(e.target.value)}
        />
        <div className="cc-foot">
          {/* tabIndex：让「验证邮箱所有权」说明在触屏/键盘下也能展开（.hint:focus-within 已有样式） */}
          <span className="hint" tabIndex={0} aria-label="发表须知">
            <IconInfo className="hint-icon" />
            <span className="hint-tip">
              <ul>
                <li>邮箱仅用于通知、获取 Gravatar 头像和反垃圾评论。</li>
                <li>验证邮箱所有权以避免被假冒发评。</li>
              </ul>
            </span>
          </span>
          <span className="aux" style={{ marginLeft: "auto" }}>
            {text.length}/300
          </span>
          {inline && (
            <button className="btn-ghost" onClick={onCancel ?? (() => {})}>
              取消
            </button>
          )}
          <button className="btn-primary" onClick={submit} disabled={busy}>
            {btnLabel}
          </button>
        </div>
      </div>
      {verifyOpen && turnstileKey && <TurnstileModal siteKey={turnstileKey} onDone={handleVerifyDone} />}
      {emailVerifyOpen && (
        <EmailVerifyModal
          email={email.trim()}
          siteKey={turnstileKey}
          onVerified={handleEmailVerified}
          onClose={() => setEmailVerifyOpen(false)}
        />
      )}
    </div>
  );
});
