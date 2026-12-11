"use client";

import { useEffect, useRef, useState, type ChangeEvent, type RefObject } from "react";
import { IconImage, IconX } from "@/components/icons";
import { toast } from "@/components/toast";
import { compressImage } from "@/components/image-utils";
import { apiForm } from "@/hooks/api";
import { isVideoUrl, mediaKindOf, type MediaKind } from "@/lib/media-kind";

const DRAFT_KEY = "composer.draft";
const TITLE_DRAFT_KEY = "composer.title";
const TITLE_MAX = 80;
/* 前端先拦的单个媒体体积上限（服务端也会拒） */
const IMAGE_MAX_BYTES = 10 * 1024 * 1024;
const VIDEO_MAX_BYTES = 50 * 1024 * 1024;
/* 图片会先压缩再上传，源文件只需拦到「大到不安全」的量级（不是上传上限） */
const IMAGE_SOURCE_MAX_BYTES = 40 * 1024 * 1024;

/** 托盘里的媒体（已上传，拿到 url） */
export interface TrayMedia {
  url: string;
  kind: MediaKind;
  alt: string;
}

/** 渲染用的托盘项：inserted = 该 url 在当前正文里出现的次数（实时算，不单独存状态） */
export interface TrayItem extends TrayMedia {
  inserted: number;
}

/* 视频图标：icons.tsx 不在本单可改范围，就地定义（形状与原型一致），发布框与修改框共用 */
export function IconVideo({ className }: { className?: string }) {
  return (
    <svg className={className} width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <rect x="2.5" y="5.5" width="12.5" height="13" rx="2.5" />
      <path d="M15 10.6l6-3.4v9.6l-6-3.4z" />
    </svg>
  );
}

/** 文件名 → alt 文案（Markdown alt 里不能出现中括号） */
export function altFromName(name: string): string {
  const base = name.replace(/\.[^.]+$/, "").replace(/[[\]]/g, "").trim();
  return base || "图片";
}

/** 托盘项 → 写进正文的 Markdown（视频也用图片语法，渲染时按扩展名分流到 <video>） */
export function mediaMdOf(item: TrayMedia): string {
  return `![${item.alt || (item.kind === "video" ? "视频" : "图片")}](${item.url})`;
}

/** 在光标处插入 Markdown：前后按需补换行，返回新值与插入后的光标位置 */
export function insertMediaMd(
  value: string,
  start: number,
  end: number,
  snippet: string
): { value: string; caret: number } {
  const before = value.slice(0, start);
  const after = value.slice(end);
  // Markdown 里单个换行仍是同一段落（图片会内联在文字里），必须留空行才能成为独立块 → 才能并排成组
  const prefix = before === "" || before.endsWith("\n\n") ? "" : before.endsWith("\n") ? "\n" : "\n\n";
  const suffix = after === "" || after.startsWith("\n\n") ? "" : after.startsWith("\n") ? "\n" : "\n\n";
  return { value: before + prefix + snippet + suffix + after, caret: (before + prefix + snippet).length };
}

/** 统计 url 在正文里出现的次数（托盘的「已插入 ×n」由它实时算） */
export function countMediaInText(text: string, url: string): number {
  if (!text || !url) return 0;
  return text.split(url).length - 1;
}

/** 托盘渲染数据：已插入次数跟着正文实时变（手动改正文也会同步） */
export function trayItemsOf(items: TrayMedia[], text: string): TrayItem[] {
  return items.map((it) => ({ ...it, inserted: countMediaInText(text, it.url) }));
}

function uploadFileName(file: File, body: Blob, video: boolean): string {
  const base = (file.name.replace(/\.[^.]+$/, "") || (video ? "video" : "image")).replace(/[^\w.-]+/g, "_");
  if (video) {
    const ext = /\.(mp4|webm|mov|m4v)$/i.exec(file.name)?.[1]?.toLowerCase() ?? "mp4";
    return `${base}.${ext}`;
  }
  const ext = body.type === "image/webp" ? "webp" : body.type === "image/png" ? "png" : "jpg";
  return `${base}.${ext}`;
}

/** 上传单个文件：契约要求一次只传一个（调用方串行循环），拿到 url 后再进托盘 */
export async function uploadMediaFile(file: File): Promise<{ url: string; kind: MediaKind }> {
  const video = file.type.startsWith("video/") || isVideoUrl(file.name);
  // 图片沿用现有 canvas 压缩；视频不二次编码
  const body = video ? file : await compressImage(file);
  if (body.size > (video ? VIDEO_MAX_BYTES : IMAGE_MAX_BYTES)) {
    toast(video ? "视频不能超过 50MB" : "图片压缩后仍超过 10MB，请换一张");
    throw new Error("too large");
  }
  const fd = new FormData();
  fd.append("images", body, uploadFileName(file, body, video));
  const r = await apiForm<{ images?: Array<{ url?: string; kind?: string }> }>("/api/admin/images", fd);
  const first = r.images?.[0];
  if (!first || typeof first.url !== "string" || first.url === "") {
    toast("上传失败，请重试");
    throw new Error("upload failed");
  }
  // 新契约会带 kind；旧响应没带时按扩展名兜底
  const kind: MediaKind =
    first.kind === "video" ? "video" : first.kind === "image" ? "image" : mediaKindOf(first.url);
  return { url: first.url, kind };
}

/** 选文件 → 体积预检 → 串行上传 → 逐个进托盘（发布框与修改框共用同一套规则） */
export function useMediaUploader(onItem: (item: TrayMedia) => void): {
  uploading: boolean;
  pick: (e: ChangeEvent<HTMLInputElement>, videoInput: boolean) => Promise<void>;
} {
  const [uploading, setUploading] = useState(false);
  const onItemRef = useRef(onItem);
  onItemRef.current = onItem;

  async function pick(e: ChangeEvent<HTMLInputElement>, videoInput: boolean) {
    const files = Array.from(e.target.files ?? []);
    e.target.value = "";
    if (files.length === 0) return;
    setUploading(true);
    try {
      for (const file of files) {
        const video = videoInput || file.type.startsWith("video/");
        // 视频不二次编码，超限直接拒；图片先压缩，这里只拦「源文件大到不安全」
        if (video && file.size > VIDEO_MAX_BYTES) {
          toast(`视频不能超过 50MB，已跳过「${file.name}」`);
          continue;
        }
        if (!video && file.size > IMAGE_SOURCE_MAX_BYTES) {
          toast(`图片源文件超过 40MB，已跳过「${file.name}」`);
          continue;
        }
        try {
          const r = await uploadMediaFile(file);
          onItemRef.current({
            url: r.url,
            kind: r.kind,
            alt: r.kind === "video" ? "视频" : altFromName(file.name),
          });
        } catch {
          /* 错误 toast 已由 api 层处理 */
        }
      }
    } finally {
      setUploading(false);
    }
  }

  return { uploading, pick };
}

/** 受控 textarea 的「插入到光标处」：插入后把光标放回插入点末尾（受控值只能渲染后再设选区） */
export function useCaretInsert(
  text: string,
  applyText: (next: string) => void
): { taRef: RefObject<HTMLTextAreaElement | null>; insert: (snippet: string) => boolean } {
  const taRef = useRef<HTMLTextAreaElement>(null);
  const caretRef = useRef<number | null>(null);

  useEffect(() => {
    const el = taRef.current;
    const caret = caretRef.current;
    if (!el || caret === null) return;
    caretRef.current = null;
    el.focus();
    el.setSelectionRange(caret, caret);
  }, [text]);

  function insert(snippet: string): boolean {
    const el = taRef.current;
    if (!el) return false;
    const start = el.selectionStart ?? el.value.length;
    const end = el.selectionEnd ?? start;
    const { value, caret } = insertMediaMd(el.value, start, end, snippet);
    caretRef.current = caret;
    applyText(value);
    return true;
  }

  return { taRef, insert };
}

/* 待插入媒体托盘（发布框 / 修改框共用）：缩略图下方是「插入」（已插入显示 ×n）与移除按钮 */
export function MediaTray({
  items,
  busy,
  onInsert,
  onInsertAll,
  onRemove,
}: {
  items: TrayItem[];
  busy: boolean;
  onInsert: (item: TrayItem) => void;
  onInsertAll: () => void;
  onRemove: (item: TrayItem) => void;
}) {
  if (items.length === 0) return null;
  const pending = items.filter((it) => it.inserted === 0).length;
  return (
    <div className="tray">
      <div className="tray-head">
        <span className="tray-note aux">
          {items.length} 项已选 · {pending} 项未插入
        </span>
        <button className="btn-mini" type="button" disabled={busy || pending === 0} onClick={onInsertAll}>
          全部插入
        </button>
      </div>
      <div className="tray-list">
        {items.map((item) => (
          <div className="tray-item" key={item.url}>
            <div className="tray-thumb">
              {item.kind === "video" ? (
                <video src={item.url} muted playsInline preload="metadata" aria-label="视频" />
              ) : (
                <img src={item.url} alt="" />
              )}
              <span className="kind">{item.kind === "video" ? "视频" : "图片"}</span>
              {item.kind === "video" && <span className="play">▶</span>}
              <button
                className="rm"
                type="button"
                title="移除媒体"
                aria-label="移除媒体"
                disabled={busy}
                onClick={() => onRemove(item)}
              >
                <IconX />
              </button>
            </div>
            <button
              className={`insert${item.inserted > 0 ? " done" : ""}`}
              type="button"
              disabled={busy}
              onClick={() => onInsert(item)}
            >
              {item.inserted > 0 ? `已插入 ×${item.inserted}` : "插入"}
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}

/* 发布框（照原型 composerHTML + 事件）：
   媒体先进「待插入」托盘（选完立刻串行上传，拿到 url 才进托盘），
   点「插入」才按光标位置写进正文 Markdown；未插入的媒体不提交、不渲染。
   字数一直统计（不再有 500 字上限），草稿保持（localStorage），发布后回第 1 页。 */
export function Composer({ onPublished }: { onPublished: () => void }) {
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");
  const [items, setItems] = useState<TrayMedia[]>([]);
  const [busy, setBusy] = useState(false);
  const imageRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLInputElement>(null);

  function updateText(next: string) {
    setText(next);
    try {
      localStorage.setItem(DRAFT_KEY, next);
    } catch {
      /* ignore */
    }
  }

  function updateTitle(next: string) {
    setTitle(next);
    try {
      localStorage.setItem(TITLE_DRAFT_KEY, next);
    } catch {
      /* ignore */
    }
  }

  const { taRef, insert } = useCaretInsert(text, updateText);
  const { uploading, pick } = useMediaUploader((item) => setItems((prev) => [...prev, item]));
  const tray = trayItemsOf(items, text);

  // 恢复草稿（正文与标题分两个键，互不影响）
  useEffect(() => {
    try {
      const d = localStorage.getItem(DRAFT_KEY);
      if (d) setText(d);
      const t = localStorage.getItem(TITLE_DRAFT_KEY);
      if (t) setTitle(t);
    } catch {
      /* ignore */
    }
  }, []);

  // textarea 自动增高
  useEffect(() => {
    const el = taRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = el.scrollHeight + "px";
  }, [text, taRef]);

  function insertSnippet(snippet: string) {
    if (!insert(snippet)) return;
    toast("已插入正文");
  }

  function insertAll() {
    const pending = tray.filter((it) => it.inserted === 0);
    if (pending.length === 0) {
      toast("没有待插入的媒体");
      return;
    }
    insertSnippet(pending.map(mediaMdOf).join("\n"));
  }

  async function publish() {
    if (busy) return;
    const md = text.trim();
    if (!md) return;
    setBusy(true);
    try {
      // 只提交正文：媒体已经以 Markdown 形式写进正文，未插入的媒体不提交
      const fd = new FormData();
      fd.append("md", md);
      if (title.trim()) fd.append("title", title.trim());
      await apiForm("/api/admin/posts", fd);
      toast("已发布");
      setItems([]);
      setTitle("");
      setText("");
      try {
        localStorage.removeItem(DRAFT_KEY);
        localStorage.removeItem(TITLE_DRAFT_KEY);
      } catch {
        /* ignore */
      }
      onPublished();
    } catch {
      /* 错误 toast 已由 api 层处理 */
    } finally {
      setBusy(false);
    }
  }

  const canPublish = !busy && !!text.trim();

  return (
    <div className="composer-a">
      <div className="composer">
        <input
          className="title-input"
          value={title}
          maxLength={TITLE_MAX}
          placeholder="标题（选填）"
          aria-label="标题（选填）"
          onChange={(e) => updateTitle(e.target.value)}
        />
        <textarea ref={taRef} placeholder="有什么新鲜事？" value={text} onChange={(e) => updateText(e.target.value)} />
      </div>
      <MediaTray
        items={tray}
        busy={busy || uploading}
        onInsert={(item) => insertSnippet(mediaMdOf(item))}
        onInsertAll={insertAll}
        onRemove={(item) => setItems((prev) => prev.filter((it) => it.url !== item.url))}
      />
      <div className="composer-toolbar">
        <button
          className="act"
          style={{ padding: 5, marginLeft: 0 }}
          title="添加图片"
          aria-label="添加图片"
          disabled={uploading}
          onClick={() => imageRef.current?.click()}
        >
          <IconImage />
        </button>
        <button
          className="act"
          style={{ padding: 5 }}
          title="添加视频"
          aria-label="添加视频"
          disabled={uploading}
          onClick={() => videoRef.current?.click()}
        >
          <IconVideo />
        </button>
        <span className="aux">支持 Markdown · 不限字数</span>
        <span className="aux counter">{text.length} 字</span>
        <button className="btn-primary" disabled={!canPublish} onClick={publish}>
          发布
        </button>
      </div>
      <input
        ref={imageRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={(e) => void pick(e, false)}
      />
      <input
        ref={videoRef}
        type="file"
        accept="video/*"
        multiple
        className="hidden"
        onChange={(e) => void pick(e, true)}
      />
    </div>
  );
}
