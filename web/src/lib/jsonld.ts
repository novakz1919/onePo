// JSON-LD 内联脚本的序列化（SEC-004）：JSON-in-HTML 必须转义 `<` / `>` / `&`。
//
// 背景：`JSON.stringify` 不转义这些字符，帖子标题、无标题时的正文摘要、站长名任一含
// `</script><img src=x onerror=...>` 就会提前闭合 <script type="application/ld+json">，
// 变成持久化 XSS 的注入点。`\u003c` 等转义在 JSON 字符串里语义不变，搜索引擎解析结果一致。

/** 对象 → 可安全放进 <script type="application/ld+json"> 的字符串 */
export function jsonLdScript(value: unknown): string {
  const json = JSON.stringify(value) ?? "null";
  return json.replace(/</g, "\\u003c").replace(/>/g, "\\u003e").replace(/&/g, "\\u0026");
}
