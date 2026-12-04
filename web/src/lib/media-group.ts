// Markdown 渲染后的 HAST 媒体分组（纯函数：输入输出都是普通对象，无 DOM / 无 React）。
// 规则与原型 parseBlocks 一致：只含 img/video 的「连续段落」合并成一组横向并排；
// 被文字段落隔开就断开；空行不断组（空行只让 Markdown 切成相邻段落，块间再插一个空白文本节点）。
// 运行时机：rehype-sanitize 之后 —— 只重排已净化的节点，组节点也不会被 sanitize 剥离。

import { mediaKindOf, type MediaKind } from "@/lib/media-kind";

/** 结构化的 HAST 节点：只声明本模块用到的字段，便于纯对象单测 */
export interface HastNodeLike {
  type?: string;
  tagName?: string;
  properties?: Record<string, unknown>;
  children?: HastNodeLike[];
  value?: unknown;
}

/** 一组并排渲染的媒体项（MediaCarousel 的输入） */
export interface MediaItem {
  kind: MediaKind;
  src: string;
  alt: string;
}

/** 媒体组节点的 className（markdown-renderer 据此渲染 MediaCarousel） */
export const MEDIA_GROUP_CLASS = "media-group";

const BLANK_TEXT = /^\s*$/;

function str(value: unknown): string {
  return typeof value === "string" ? value : "";
}

/** img/video 元素 → 媒体项；其余节点返回 null */
function mediaOf(node: HastNodeLike): MediaItem | null {
  if (node.type !== "element" || (node.tagName !== "img" && node.tagName !== "video")) return null;
  const src = str(node.properties?.src).trim();
  if (!src) return null;
  const alt = str(node.properties?.alt);
  return { kind: node.tagName === "video" ? "video" : mediaKindOf(src), src, alt };
}

/** 段落是否「只含媒体」：允许空白文本节点（同一行的两张图之间就是空白文本） */
function mediaItemsOfParagraph(node: HastNodeLike): MediaItem[] | null {
  if (node.type !== "element" || node.tagName !== "p") return null;
  const items: MediaItem[] = [];
  for (const child of node.children ?? []) {
    if (child.type === "text") {
      if (!BLANK_TEXT.test(str(child.value))) return null;
      continue;
    }
    const item = mediaOf(child);
    if (!item) return null;
    items.push(item);
  }
  return items.length > 0 ? items : null;
}

/** 从媒体组节点取媒体项（渲染用；组节点的子节点是摊平的 img/video） */
export function mediaItemsOf(node: HastNodeLike | undefined): MediaItem[] {
  if (!node?.children) return [];
  const items: MediaItem[] = [];
  for (const child of node.children) {
    const item = mediaOf(child);
    if (item) items.push(item);
  }
  return items;
}

/** 就地重排 HAST（rehype 插件惯例）：连续纯媒体段落 → 一个媒体组节点 */
export function groupMediaTree(root: HastNodeLike): void {
  const children = root.children;
  if (!children || children.length === 0) return;

  const out: HastNodeLike[] = [];
  let run: HastNodeLike[] | null = null;

  const flush = (): void => {
    if (!run) return;
    out.push({
      type: "element",
      tagName: "div",
      properties: { className: [MEDIA_GROUP_CLASS] },
      children: run,
    });
    run = null;
  };

  for (const child of children) {
    // 块间空白文本节点（remark-rehype 在每个块之间插一个 "\n"）：既不断组也不渲染
    if (child.type === "text" && BLANK_TEXT.test(str(child.value))) continue;

    const items = mediaItemsOfParagraph(child);
    if (items) {
      const elements = (child.children ?? []).filter((c) => mediaOf(c) !== null);
      if (run) run.push(...elements);
      else run = [...elements];
      continue;
    }
    flush();
    out.push(child);
  }
  flush();
  root.children = out;
}
