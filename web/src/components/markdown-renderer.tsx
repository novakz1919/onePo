import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import rehypeSanitize from "rehype-sanitize";

import { CodeBlock } from "@/components/code-block";
import { MediaCarousel } from "@/components/media-carousel";
import { MdTable } from "@/components/md-table";
import { openLightbox } from "@/components/lightbox";
import { codeBlockOf } from "@/lib/code-block";
import { MEDIA_GROUP_CLASS, groupMediaTree, mediaItemsOf, type HastNodeLike } from "@/lib/media-group";
import { isVideoUrl } from "@/lib/media-kind";

/* rehype 插件：连续「纯媒体段落」合并成一组横向并排。
   放在 rehype-sanitize 之后跑：只重排已净化的节点，生成的组节点也不会被 sanitize 剥离。 */
function rehypeGroupMedia() {
  return (tree: HastNodeLike): void => {
    groupMediaTree(tree);
  };
}

/* Markdown 渲染（全站统一）：react-markdown + remark-gfm + rehype-sanitize（默认 schema）。
   链接覆盖 rel="nofollow noopener noreferrer" + target="_blank"；
   图片按 url 扩展名分流：视频交原生 <video>，图片给 320px 上限类 + 点击开灯箱；
   媒体组节点交给 MediaCarousel 并排渲染。 */
const components: Components = {
  a: ({ href, children }) => (
    <a href={href} target="_blank" rel="nofollow noopener noreferrer">
      {children}
    </a>
  ),
  img: ({ src, alt }) => {
    if (typeof src !== "string" || !src) return null;
    if (isVideoUrl(src)) {
      return (
        <video
          className="md-video"
          src={src}
          controls
          playsInline
          preload="metadata"
          aria-label={alt || "视频"}
        />
      );
    }
    return (
      <img
        className="md-media"
        src={src}
        alt={alt ?? ""}
        loading="lazy"
        decoding="async"
        role="button"
        tabIndex={0}
        onClick={() => openLightbox(src)}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            openLightbox(src);
          }
        }}
      />
    );
  },
  div: ({ node, ...rest }) => {
    if (rest.className === MEDIA_GROUP_CLASS && node) {
      return <MediaCarousel items={mediaItemsOf(node)} />;
    }
    return <div {...rest} />;
  },
  pre: ({ node }) => {
    const { lang, code } = codeBlockOf(node);
    return <CodeBlock lang={lang} code={code} />;
  },
  /* GFM 表格：包一层横滑容器（窄屏列多时不挤成竖排），样式见 globals.css 的 .md-table-* */
  table: ({ children }) => <MdTable>{children}</MdTable>,
};

export function MarkdownRenderer({ md }: { md: string }) {
  return (
    <ReactMarkdown
      remarkPlugins={[remarkGfm]}
      rehypePlugins={[rehypeSanitize, rehypeGroupMedia]}
      components={components}
    >
      {md}
    </ReactMarkdown>
  );
}
