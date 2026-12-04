// 帖子媒体的统一清单：正文里的 `![alt](url)` 引用 + post_images 表里的行 → 一条「本条媒体」列表。
// 编辑弹窗据此显示预览（图片/视频），删除时按 url 反推 R2 key 走对应接口。

import { mediaKindOf, type MediaKind } from "@/lib/media-kind";

export interface PostMediaItem {
  url: string;
  kind: MediaKind;
  /** 正文里引用了 = true；只在 post_images 里 = false（旧帖有行但没插进正文） */
  inText: boolean;
}

/** 正文里的媒体语法（图片和视频共用一个语法，视频按扩展名分流） */
const MD_MEDIA_RE = /!\[[^\]]*\]\(\s*([^)\s]+)(?:\s+"[^"]*")?\s*\)/g;

/** 正文里出现过的媒体 url（去重、保持出现顺序） */
export function mediaUrlsInMd(md: string): string[] {
  const seen = new Set<string>();
  const urls: string[] = [];
  for (const m of md.matchAll(MD_MEDIA_RE)) {
    const url = m[1];
    if (!seen.has(url)) {
      seen.add(url);
      urls.push(url);
    }
  }
  return urls;
}

/** 正文里引用某个媒体的次数（编辑弹窗显示 ×n 与判断「是否还在正文里」） */
export function mediaCountInMd(md: string, url: string): number {
  let n = 0;
  for (const m of md.matchAll(MD_MEDIA_RE)) {
    if (m[1] === url) n += 1;
  }
  return n;
}

/** 「本条媒体」清单：正文顺序在前，正文里没有的 post_images 行附在后面 */
export function mergePostMedia(md: string, stored: readonly string[] = []): PostMediaItem[] {
  const urls = mediaUrlsInMd(md);
  const seen = new Set(urls);
  const items: PostMediaItem[] = urls.map((url) => ({ url, kind: mediaKindOf(url), inText: true }));
  for (const url of stored) {
    if (seen.has(url)) continue;
    seen.add(url);
    items.push({ url, kind: mediaKindOf(url), inText: false });
  }
  return items;
}

/** url → R2 key（只认本站 /img/posts/... 与 /img/content/...；外链返回 null；忽略 ?v= / #t=） */
export function r2KeyOf(url: string): string | null {
  const m = /^\/img\/([^?#]+)/.exec(url.trim());
  if (!m) return null;
  const key = m[1];
  if (key.includes("..")) return null;
  if (!key.startsWith("posts/") && !key.startsWith("content/")) return null;
  return key;
}

/** 这个 key 是否属于本帖（决定删除时走 post_images 接口还是 content 接口） */
export function isPostOwnedKey(key: string | null, postId: number): boolean {
  return key !== null && key.startsWith(`posts/${postId}/`);
}
