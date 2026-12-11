"use client";

import { useEffect, useRef, useState } from "react";
import { IconImage, IconX } from "@/components/icons";
import {
  IconVideo,
  mediaMdOf,
  useCaretInsert,
  useMediaUploader,
} from "@/components/composer";
import { Modal, stripImageRef } from "@/components/modal";
import { toast } from "@/components/toast";
import { openLightbox } from "@/components/lightbox";
import { apiDelete, apiPatch } from "@/hooks/api";
import { isPostOwnedKey, mergePostMedia, r2KeyOf, type PostMediaItem } from "@/lib/media-list";

/* 编辑动态弹窗：Markdown + 标题（选填，清空即回到无标题展示）。
   编辑框下方是「本条媒体」清单：正文引用与 post_images 行合并成一条，图片/视频都有缩略图预览，
   点缩略图开灯箱（图片放大 / 视频播放），点 ✕ 立即从图床（R2）删除并同步清掉正文引用。
   新选的图片/视频上传后直接插到光标处，出现在清单里。
   保存 PATCH md + title；媒体增删成功后通过 onImagesChanged 让详情页重取数据。 */
export function PostEditModal({
  open,
  postId,
  initialTitle,
  initialMd,
  images,
  onSaved,
  onImagesChanged,
  onClose,
}: {
  open: boolean;
  postId: number;
  initialTitle: string;
  initialMd: string;
  images: string[];
  onSaved: () => void;
  onImagesChanged: () => void;
  onClose: () => void;
}) {
  const [title, setTitle] = useState(initialTitle);
  const [text, setText] = useState(initialMd);
  const [stored, setStored] = useState<string[]>(images);
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);
  const imageRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLInputElement>(null);
  // 打开瞬间的最新 props：图片增删会触发父级重取数据，不能因此覆盖正在编辑的正文
  const latest = useRef({ title: initialTitle, md: initialMd, images });
  latest.current = { title: initialTitle, md: initialMd, images };

  const { taRef, insert } = useCaretInsert(text, setText);
  const { uploading, pick } = useMediaUploader((item) => {
    if (insert(mediaMdOf(item))) toast("已插入正文");
  });
  const media = mergePostMedia(text, stored);

  // 每次打开：标题/正文回到服务端值，媒体清单重建
  useEffect(() => {
    if (!open) return;
    setTitle(latest.current.title);
    setText(latest.current.md);
    setStored(latest.current.images);
  }, [open]);

  /** 立即删除：帖内媒体删 post_images 行 + R2 对象；content/ 媒体删 R2 对象；外链只清正文引用。
      删完顺手把去掉引用的正文落库，避免「关掉弹窗没保存 → 正文还指向已删对象」的破图。 */
  async function removeMedia(item: PostMediaItem) {
    const key = r2KeyOf(item.url);
    const nextText = stripImageRef(text, item.url);
    setRemoving(item.url);
    try {
      if (key && isPostOwnedKey(key, postId)) {
        await apiDelete(`/api/admin/posts/${postId}/images?key=${encodeURIComponent(key)}`);
        setStored((prev) => prev.filter((url) => url !== item.url));
        onImagesChanged();
      } else if (key && key.startsWith("content/")) {
        await apiDelete(`/api/admin/images?key=${encodeURIComponent(key)}`);
      }
      setText(nextText);
      // 正文里的引用一并清掉：对象/行已删，正文还指向它就会破图
      await apiPatch(`/api/admin/posts/${postId}`, { md: nextText.trim() });
      toast(item.kind === "video" ? "视频已删除" : "图片已删除");
    } catch {
      /* 错误 toast 已由 api 层处理 */
    } finally {
      setRemoving(null);
    }
  }

  function insertMedia(item: PostMediaItem) {
    if (insert(mediaMdOf({ url: item.url, kind: item.kind, alt: "" }))) toast("已插入正文");
  }

  async function save() {
    setBusy(true);
    try {
      await apiPatch(`/api/admin/posts/${postId}`, { md: text.trim(), title: title.trim() });
      toast("动态已更新");
      onSaved();
    } catch {
      /* 错误 toast 已由 api 层处理 */
    } finally {
      setBusy(false);
    }
  }

  if (!open) return null;
  return (
    <Modal title="编辑动态" onClose={onClose} busy={busy || uploading}>
      <div className="field">
        <input
          className="title-input"
          value={title}
          maxLength={80}
          placeholder="标题（选填）"
          onChange={(e) => setTitle(e.target.value)}
        />
        <textarea ref={taRef} rows={5} value={text} onChange={(e) => setText(e.target.value)} />
      </div>
      <div className="md-hint">支持 Markdown：**加粗** *斜体* `代码` [链接](https://…) 、列表、引用</div>
      {media.length > 0 && (
        <div className="edit-media">
          <div className="em-head">
            本条媒体 · 共 {media.length} 个
            {removing && <span className="em-busy">删除中…</span>}
          </div>
          <div className="em-grid">
            {media.map((item) => (
              <div className={`em-item${removing === item.url ? " pending" : ""}`} key={item.url}>
                <button
                  type="button"
                  className="em-thumb"
                  title={item.kind === "video" ? "播放视频" : "查看大图"}
                  aria-label={item.kind === "video" ? "播放视频" : "查看大图"}
                  onClick={() => openLightbox(item.url)}
                >
                  {item.kind === "video" ? (
                    <>
                      <video src={`${item.url}#t=0.1`} muted playsInline preload="metadata" aria-hidden="true" />
                      <span className="em-play" aria-hidden="true">
                        ▶
                      </span>
                    </>
                  ) : (
                    <img src={item.url} alt="" loading="lazy" decoding="async" />
                  )}
                  <span className="em-kind">{item.kind === "video" ? "视频" : "图片"}</span>
                </button>
                <button
                  type="button"
                  className="em-del"
                  title="从图床删除"
                  aria-label="从图床删除"
                  disabled={removing === item.url}
                  onClick={() => void removeMedia(item)}
                >
                  <IconX />
                </button>
                <div className="em-cap">
                  {item.inText ? "在正文中" : "未插入正文"}
                  {!item.inText && (
                    <button type="button" className="em-ins" onClick={() => insertMedia(item)}>
                      插入
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
          <div className="em-note">点 ✕ 立即从图床（R2）删除，同时移除正文引用，不可恢复。</div>
        </div>
      )}
      <div className="modal-foot">
        <button
          className="btn-ghost"
          title="添加图片"
          aria-label="添加图片"
          disabled={uploading}
          onClick={() => imageRef.current?.click()}
        >
          <IconImage />
        </button>
        <button
          className="btn-ghost"
          title="添加视频"
          aria-label="添加视频"
          disabled={uploading}
          onClick={() => videoRef.current?.click()}
        >
          <IconVideo />
        </button>
        <button className="btn-ghost" style={{ marginLeft: "auto" }} onClick={onClose}>
          取消
        </button>
        <button className="btn-primary" onClick={save} disabled={busy || uploading || !text.trim()}>
          保存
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
    </Modal>
  );
}
