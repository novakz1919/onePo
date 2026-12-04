"use client";

import { useEffect, useState } from "react";

import { isVideoUrl } from "@/lib/media-kind";

interface Preview {
  src: string;
  kind: "image" | "video";
}

type Listener = (preview: Preview) => void;

const listeners = new Set<Listener>();

/** 任意位置打开灯箱（点击图片/视频调用）：按扩展名判定是图片放大还是视频播放 */
export function openLightbox(src: string): void {
  const preview: Preview = { src, kind: isVideoUrl(src) ? "video" : "image" };
  listeners.forEach((l) => l(preview));
}

export function LightboxHost() {
  const [preview, setPreview] = useState<Preview | null>(null);

  useEffect(() => {
    const on: Listener = (p) => setPreview(p);
    listeners.add(on);
    return () => {
      listeners.delete(on);
    };
  }, []);

  useEffect(() => {
    if (!preview) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setPreview(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [preview]);

  if (!preview) return null;
  return (
    <div
      className="overlay lightbox-overlay"
      onClick={(e) => {
        if (e.target === e.currentTarget) setPreview(null);
      }}
    >
      {preview.kind === "video" ? (
        <video
          className="lightbox-video"
          src={preview.src}
          controls
          autoPlay
          playsInline
          aria-label="视频播放"
        />
      ) : (
        <img src={preview.src} alt="图片预览" />
      )}
      <button
        className="lightbox-close"
        title="关闭"
        aria-label={preview.kind === "video" ? "关闭视频播放" : "关闭图片预览"}
        onClick={() => setPreview(null)}
      >
        ✕
      </button>
    </div>
  );
}
