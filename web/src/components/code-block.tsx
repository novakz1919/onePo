import { CodeCopy } from "@/components/code-copy";

/* 代码块（卡片式，A 方案）：头栏放语言标签 + 复制按钮，下面 <pre><code> 原样输出。
   Markdown 渲染时把 <pre> 覆写成本组件（见 markdown-renderer）。 */
export function CodeBlock({ lang, code }: { lang: string; code: string }) {
  return (
    <figure className="code-block">
      <figcaption className="code-bar">
        <span className="code-lang">{lang || "text"}</span>
        <CodeCopy code={code} />
      </figcaption>
      <pre>
        <code>{code}</code>
      </pre>
    </figure>
  );
}
