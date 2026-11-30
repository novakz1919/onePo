"use client";

import { MediaCarousel } from "@/components/media-carousel";
import { mediaKindOf } from "@/lib/media-kind";

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** 只在「图片语法」里出现才算已渲染：正文里仅作为链接/代码文字出现同一 url 时不能误判 */
function imageRefRe(url: string): RegExp {
  return new RegExp(`!\\[[^\\]]*\\]\\(\\s*${escapeRe(url)}\\s*\\)`);
}

/* 旧帖 images 数组（/img/posts/<id>/<uuid>.<ext>）渲染：作为一组并排挂在 md 之后。
   md 里已经写过的 url 去重，避免同一张图渲染两次（旧帖编辑后把图插进正文的情况）。 */
export function PostImages({ images, md }: { images: string[]; md: string }) {
  const rest = images.filter((url) => url && !imageRefRe(url).test(md));
  if (rest.length === 0) return null;
  return (
    <MediaCarousel
      items={rest.map((url) => {
        const kind = mediaKindOf(url);
        return { kind, src: url, alt: kind === "video" ? "视频" : "图片" };
      })}
    />
  );
}
