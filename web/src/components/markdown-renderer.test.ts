// Markdown 渲染的表格契约：GFM 表格必须穿过 sanitize、包进横滑容器，并保留列对齐。
// 用 SSR 静态渲染断言最终 HTML（不跑浏览器，样式本身由 globals.css 的 .md-table-* 决定）。

import assert from "node:assert/strict";
import { test } from "node:test";
import React, { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { MarkdownRenderer } from "@/components/markdown-renderer";

/* tsconfig 是 jsx: preserve，tsx 跑测试时按经典转译输出 React.createElement，
   组件模块里的 JSX 需要全局 React；生产由 Next/SWC 用自动运行时，这里只在测试进程内补齐。 */
(globalThis as typeof globalThis & { React?: typeof React }).React = React;

function render(md: string): string {
  return renderToStaticMarkup(createElement(MarkdownRenderer, { md }));
}

test("GFM 表格：sanitize 后仍保留，包一层横滑容器，提示行默认不显示", () => {
  const md = [
    "| 方案 | 月费 | 结论 |",
    "| --- | ---: | :---: |",
    "| Cloudflare | $0 | 已迁移 |",
    "| Vercel | $20 | 备选 |",
  ].join("\n");
  const html = render(md);

  assert.match(
    html,
    /<div class="md-table-wrap"><div class="md-table-scroll"><table><thead>/,
    "横滑容器结构"
  );
  assert.match(html, /<div class="md-table-hint">可左右滑动查看完整表格<\/div>/, "提示行");
  assert.doesNotMatch(html, /is-scrollable/, "服务端渲染时还不测量，提示行保持隐藏");
});

test("表格列对齐：分隔行的冒号变成单元格内联样式", () => {
  const md = ["| a | b | c |", "| --- | ---: | :---: |", "| 1 | 2 | 3 |"].join("\n");
  const html = render(md);

  assert.match(html, /<th[^>]*style="text-align:right">b<\/th>/, "右对齐表头");
  assert.match(html, /<th[^>]*style="text-align:center">c<\/th>/, "居中表头");
  assert.match(html, /<td[^>]*style="text-align:right">2<\/td>/, "右对齐单元格");
  assert.match(html, /<td>1<\/td>/, "未指定对齐时保持默认（左）");
});

test("普通 Markdown 不产生表格容器", () => {
  const html = render("**加粗** 与 [链接](https://example.com)");

  assert.doesNotMatch(html, /md-table-wrap/);
  assert.match(html, /<strong>加粗<\/strong>/);
  assert.match(html, /rel="nofollow noopener noreferrer"/);
});

test("XSS：原始 HTML（script/iframe/事件属性）在 markdown 源码中被整体剥离", () => {
  const html = render("正文<script>alert(1)</script><iframe src=\"https://evil.example\"></iframe>");

  assert.doesNotMatch(html, /<script/i, "script 标签被剥离");
  assert.doesNotMatch(html, /<iframe/i, "iframe 标签被剥离");
  assert.doesNotMatch(html, /onerror/i, "事件属性不出现在输出");
  assert.match(html, /正文/, "原始 HTML 之前的正常文本保留");
});

test("XSS：注入图片的事件属性与危险协议 src 均不渲染", () => {
  const html = render('<img src="x" onerror="alert(1)">![x](javascript:alert(1))');

  assert.doesNotMatch(html, /<img/i, "危险图片不渲染");
  assert.doesNotMatch(html, /onerror/i);
  assert.doesNotMatch(html, /javascript:/i);
});

test("XSS：javascript:/data: 链接被剥离 href（死链，无执行向量）", () => {
  const js = render("[点我](javascript:alert(1))");
  assert.doesNotMatch(js, /href/i, "javascript: 链接无 href");
  assert.doesNotMatch(js, /javascript:/i);

  const data = render("[点我](data:text/html,<script>alert(1)</script>)");
  assert.doesNotMatch(data, /href/i, "data: 链接无 href");
  assert.doesNotMatch(data, /<script/i);
});

test("正常 http(s) 链接保留 href 与 rel 三连", () => {
  const html = render("[示例](https://example.com/page?a=1)");

  assert.match(html, /href="https:\/\/example\.com\/page\?a=1"/);
  assert.match(html, /rel="nofollow noopener noreferrer"/);
});
