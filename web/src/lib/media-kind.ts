// 媒体类型判定（纯函数，无 DOM / 无 React）：按 url 扩展名区分视频与图片。
// 契约：内容媒体 url 形如 /img/content/<uuid>.<ext>，旧帖形如 /img/posts/<id>/<uuid>.<ext>，
// 允许带 query / hash；只有 .mp4/.webm/.mov/.m4v 视为视频，其余一律按图片渲染。

export type MediaKind = "image" | "video";

const VIDEO_URL = /\.(mp4|webm|mov|m4v)(?:[?#]|$)/i;

export function isVideoUrl(url: string): boolean {
  return VIDEO_URL.test(url.trim());
}

export function mediaKindOf(url: string): MediaKind {
  return isVideoUrl(url) ? "video" : "image";
}
