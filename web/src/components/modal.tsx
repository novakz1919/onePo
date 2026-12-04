"use client";

import { useEffect, useId, useRef, useState, type ChangeEvent, type ReactNode } from "react";
import { IconImage, IconX } from "@/components/icons";
import { compressImage } from "@/components/image-utils";
import { apiDelete, apiForm } from "@/hooks/api";

/* 弹窗三件套：Modal（遮罩+标题）、ConfirmDialog（删除确认，文案照原型）、
   EditModal（Markdown 编辑：动态/关于页/友链说明/留言板说明；可选插图上传与管理） */

const FOCUSABLE =
  'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

function focusables(box: HTMLElement): HTMLElement[] {
  // 过滤 display:none 的隐藏输入（如插图上传 file input），否则焦点陷阱边界会算错
  return Array.from(box.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
    (el) => el.getClientRects().length > 0
  );
}

export function Modal({
  title,
  onClose,
  busy = false,
  children,
}: {
  title: string;
  onClose: () => void;
  /** 请求进行中时忽略 Esc，避免误关 */
  busy?: boolean;
  children: ReactNode;
}) {
  const titleId = useId();
  const boxRef = useRef<HTMLDivElement>(null);
  const previousFocus = useRef<HTMLElement | null>(null);

  // 打开时把焦点移入弹窗，关闭时还原
  useEffect(() => {
    previousFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const box = boxRef.current;
    if (!box) return;
    const first = focusables(box)[0];
    (first ?? box).focus();
    return () => previousFocus.current?.focus();
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        // 灯箱盖在弹窗上时，Esc 只关灯箱，不能连带把正在编辑的弹窗关掉
        if (document.querySelector(".lightbox-overlay")) return;
        if (!busy) onClose();
        return;
      }
      if (e.key !== "Tab") return;
      const box = boxRef.current;
      if (!box) return;
      const nodes = focusables(box);
      if (nodes.length === 0) {
        e.preventDefault();
        box.focus();
        return;
      }
      const first = nodes[0];
      const last = nodes[nodes.length - 1];
      const active = document.activeElement;
      if (active === box) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
        return;
      }
      if (e.shiftKey) {
        if (active === first || !box.contains(active)) {
          e.preventDefault();
          last.focus();
        }
      } else if (active === last || !box.contains(active)) {
        e.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, onClose]);

  return (
    <div className="overlay">
      <div
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        ref={boxRef}
        tabIndex={-1}
      >
        <h3 id={titleId}>{title}</h3>
        {children}
      </div>
    </div>
  );
}

export function ConfirmDialog({
  open,
  title,
  text,
  onConfirm,
  onClose,
  busy,
}: {
  open: boolean;
  title: string;
  text: string;
  onConfirm: () => void;
  onClose: () => void;
  busy?: boolean;
}) {
  if (!open) return null;
  return (
    <Modal title={title} onClose={onClose} busy={busy}>
      <p className="aux" style={{ lineHeight: 1.6 }}>
        {text}
      </p>
      <div className="modal-foot">
        <button className="btn-ghost" onClick={onClose}>
          取消
        </button>
        <button className="btn-danger" onClick={onConfirm} disabled={busy}>
          确认删除
        </button>
      </div>
    </Modal>
  );
}

/* 关于页插图引用：只识别本地上传的 /img/content/... 图片（可增删）；
   外部链接图片不纳入管理。 */
const CONTENT_IMAGE_RE = /!\[[^\]]*\]\(\s*(\/img\/content\/[a-zA-Z0-9-]+\.(?:png|jpe?g|webp|gif))\s*\)/g;

function contentImageUrls(md: string): string[] {
  const urls: string[] = [];
  const seen = new Set<string>();
  for (const m of md.matchAll(CONTENT_IMAGE_RE)) {
    if (!seen.has(m[1])) {
      seen.add(m[1]);
      urls.push(m[1]);
    }
  }
  return urls;
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function stripImageRef(md: string, url: string): string {
  return md.replace(new RegExp(`!\\[[^\\]]*\\]\\(\\s*${escapeRe(url)}\\s*\\)`, "g"), "");
}

export function EditModal({
  open,
  title,
  initial,
  onSubmit,
  onClose,
  busy,
  allowEmpty,
  imageUpload,
}: {
  open: boolean;
  title: string;
  initial: string;
  onSubmit: (text: string) => void;
  onClose: () => void;
  busy?: boolean;
  /** 友链说明/留言板说明允许清空 */
  allowEmpty?: boolean;
  /** 插图上传与管理（关于页）：压缩后传 /api/admin/images，光标处插入 ![](url)；
      已有插图以网格展示、可逐张删除（同步删 R2 与 Markdown 引用） */
  imageUpload?: boolean;
}) {
  const [text, setText] = useState(initial);
  const [imgBusy, setImgBusy] = useState(false);
  const taRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) setText(initial);
  }, [open, initial]);

  function insertAtCursor(fragment: string) {
    const ta = taRef.current;
    setText((prev) => {
      const start = ta?.selectionStart ?? prev.length;
      const end = ta?.selectionEnd ?? prev.length;
      const next = prev.slice(0, start) + fragment + prev.slice(end);
      requestAnimationFrame(() => {
        const el = taRef.current;
        if (el) {
          el.focus();
          el.selectionStart = el.selectionEnd = start + fragment.length;
        }
      });
      return next;
    });
  }

  async function handlePick(e: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []).slice(0, 9);
    e.target.value = "";
    if (files.length === 0) return;
    setImgBusy(true);
    try {
      const fd = new FormData();
      for (const f of files) {
        const blob = await compressImage(f);
        const ext = blob.type === "image/webp" ? "webp" : blob.type === "image/png" ? "png" : "jpg";
        const base = f.name.replace(/\.[^.]+$/, "") || "image";
        fd.append("images", blob, `${base}.${ext}`);
      }
      const r = await apiForm<{ images: { url: string }[] }>("/api/admin/images", fd);
      insertAtCursor(r.images.map((im) => `![](${im.url})`).join("\n") + "\n");
    } catch {
      /* 错误 toast 已由 api 层处理 */
    } finally {
      setImgBusy(false);
    }
  }

  async function removeImage(url: string) {
    const key = url.replace(/^\/img\//, "");
    setImgBusy(true);
    try {
      await apiDelete(`/api/admin/images?key=${encodeURIComponent(key)}`);
      setText((prev) => stripImageRef(prev, url));
    } catch {
      /* 错误 toast 已由 api 层处理 */
    } finally {
      setImgBusy(false);
    }
  }

  const imageUrls = imageUpload ? contentImageUrls(text) : [];

  if (!open) return null;
  return (
    <Modal title={title} onClose={onClose} busy={busy || imgBusy}>
      <div className="field">
        <textarea ref={taRef} rows={5} value={text} onChange={(e) => setText(e.target.value)} />
      </div>
      <div className="md-hint">
        支持 Markdown：**加粗** *斜体* `代码` [链接](https://…) 、列表、引用{imageUpload ? "、图片" : ""}
      </div>
      {imageUpload && imageUrls.length > 0 && (
        <div className="edit-imgs">
          {imageUrls.map((url) => (
            <div className="edit-img" key={url}>
              <img src={url} alt="" loading="lazy" />
              <button className="rm" title="删除图片" aria-label="删除图片" disabled={imgBusy} onClick={() => removeImage(url)}>
                <IconX />
              </button>
            </div>
          ))}
        </div>
      )}
      <div className="modal-foot">
        {imageUpload && (
          <button
            className="btn-ghost"
            style={{ marginRight: "auto" }}
            title="上传图片（插入 Markdown）"
            aria-label="上传图片"
            onClick={() => fileRef.current?.click()}
            disabled={imgBusy}
          >
            <IconImage />
            {imgBusy ? "上传中…" : null}
          </button>
        )}
        <button className="btn-ghost" onClick={onClose}>
          取消
        </button>
        <button
          className="btn-primary"
          onClick={() => onSubmit(text.trim())}
          disabled={busy || (!allowEmpty && !text.trim())}
        >
          保存
        </button>
      </div>
      {imageUpload && (
        <input ref={fileRef} type="file" accept="image/*" multiple className="hidden" onChange={handlePick} />
      )}
    </Modal>
  );
}
