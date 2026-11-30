// 代码块渲染的纯函数：从 react-markdown 的 <pre> 节点里取出语言标签与源码。
// 放在 lib 里便于单测（组件只做展示与复制按钮）。

interface HastLike {
  type?: string;
  value?: unknown;
  tagName?: string;
  properties?: Record<string, unknown>;
  children?: unknown[];
}

function isObject(v: unknown): v is HastLike {
  return typeof v === "object" && v !== null;
}

/** 节点内所有文本拼接（<code> 里通常是单个 text 节点） */
export function codeTextOf(node: unknown): string {
  if (typeof node === "string") return node;
  if (!isObject(node)) return "";
  if (node.type === "text" && typeof node.value === "string") return node.value;
  if (Array.isArray(node.children)) return node.children.map(codeTextOf).join("");
  return "";
}

/** className 里的 language-xxx（可能是数组，也可能是空格分隔字符串） */
export function langFromClassName(className: unknown): string {
  const list = Array.isArray(className)
    ? className
    : typeof className === "string"
      ? className.split(/\s+/)
      : [];
  for (const item of list) {
    if (typeof item !== "string") continue;
    if (item.startsWith("language-")) return item.slice("language-".length).toLowerCase();
  }
  return "";
}

/** <pre> 节点 → { lang, code }；没有 <code> 子元素时退化为 pre 自身的文本 */
export function codeBlockOf(preNode: unknown): { lang: string; code: string } {
  if (!isObject(preNode)) return { lang: "", code: "" };
  const codeEl = (preNode.children ?? []).find(
    (child) => isObject(child) && child.type === "element" && child.tagName === "code",
  );
  if (!isObject(codeEl)) return { lang: "", code: codeTextOf(preNode) };
  return { lang: langFromClassName(codeEl.properties?.className), code: codeTextOf(codeEl) };
}
