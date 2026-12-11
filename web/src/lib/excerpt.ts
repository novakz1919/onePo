// 时间线摘要与纯文本：Markdown → 纯文本，只在「完整句子」处收尾。
// 服务端按保守字宽预算截（窄屏 3 行左右），客户端 PostExcerpt 再按真实容器宽度精修到 3 行。
// RSS / 详情页 metadata 也复用这里的纯文本规则，保证三处口径一致。

/** 服务端保守预算：约 3 行 @375px（15.5px 字号、22 字/行） */
export const EXCERPT_MAX_CHARS = 66;

/** Markdown → 纯文本：去掉代码块、媒体语法与各类标记，段落内换行保留为 \n */
export function plainTextOf(md: string): string {
  return String(md ?? "")
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/!\[[^\]]*\]\([^)\s]+\)/g, "")
    .replace(/\[([^\]]+)\]\([^)\s]+\)/g, "$1")
    .replace(/^\s*#{1,6}\s+/gm, "")
    .replace(/^\s*>\s?/gm, "")
    .replace(/^\s*[-*+]\s+/gm, "")
    .replace(/^\s*\d+\.\s+/gm, "")
    // 表格整行不进摘要（GFM 表格：分隔行 + 首尾竖线的数据行），避免标题/摘要是「| 列 | 列 |」
    .replace(/^\s*\|?[\s:|-]{3,}\|?\s*$/gm, "")
    .replace(/^\s*\|.*\|\s*$/gm, "")
    .replace(/`([^`\n]+)`/g, "$1")
    .replace(/<\/?[a-zA-Z][^>]*>/g, " ")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\*\*([^*\n]+)\*\*/g, "$1")
    .replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, "$1$2")
    .replace(/~~([^~\n]+)~~/g, "$1")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{2,}/g, "\n")
    .trim();
}

/**
 * 按「句」切分：句末标点（。！？!?…）与换行都是边界；每个单元自带结尾的换行。
 * 例：`甲。乙。\n丙` → ["甲。", "乙。\n", "丙"]
 */
export function sentenceUnits(text: string): string[] {
  if (!text) return [];
  return text.match(/[^。！？!?…\n]+[。！？!?…]*\n*|\n+/g) ?? [text];
}

/**
 * 摘要：在完整句（或完整段落）处收尾，不截半句。
 * - 单元整句收纳，超出 maxChars 就停在这个句子之前；
 * - 首句本身超预算时完整保留（宁可长一行，也不切半句）。
 */
export function excerptOf(md: string, maxChars: number = EXCERPT_MAX_CHARS): string {
  const text = plainTextOf(md);
  if (!text) return "";
  const units = sentenceUnits(text).filter((unit) => unit.trim() !== "");
  let out = "";
  for (const unit of units) {
    // 计长忽略行尾换行，但拼接时保留换行（段落边界不能丢）
    const piece = unit.trimEnd();
    if (out !== "" && out.trimEnd().length + piece.length > maxChars) break;
    out += unit;
  }
  return out.trimEnd();
}
