// 代码块纯函数单测：从 <pre> 节点取语言标签与源码（react-markdown 的 hast 形状）。

import assert from "node:assert/strict";
import { test } from "node:test";

import { codeBlockOf, codeTextOf, langFromClassName } from "@/lib/code-block";

function text(value: string) {
  return { type: "text", value };
}

function code(className: unknown, ...children: unknown[]) {
  return { type: "element", tagName: "code", properties: { className }, children };
}

function pre(...children: unknown[]) {
  return { type: "element", tagName: "pre", properties: {}, children };
}

test("多行源码完整拼接、换行保留", () => {
  const node = pre(code(["language-ts"], text("const a = 1;\nconst b = 2;")));
  assert.deepEqual(codeBlockOf(node), { lang: "ts", code: "const a = 1;\nconst b = 2;" });
});

test("没有 language- 前缀时语言为空（头栏显示 text）", () => {
  const node = pre(code(undefined, text("hello")));
  assert.deepEqual(codeBlockOf(node), { lang: "", code: "hello" });
});

test("className 为空格分隔字符串、大小写混合时取出小写语言", () => {
  assert.equal(langFromClassName("language-JS hljs"), "js");
  assert.equal(langFromClassName(["hljs", "language-bash"]), "bash");
  assert.equal(langFromClassName(undefined), "");
});

test("源码被拆成多个文本节点时也能拼回", () => {
  const node = pre(code(["language-html"], text("<div>"), text("hi"), text("</div>")));
  assert.equal(codeBlockOf(node).code, "<div>hi</div>");
});

test("没有 <code> 子元素：退化为 <pre> 自身文本", () => {
  const node = pre(text("raw"));
  assert.deepEqual(codeBlockOf(node), { lang: "", code: "raw" });
  assert.equal(codeTextOf(node), "raw");
});

test("空/非法节点不抛错", () => {
  assert.deepEqual(codeBlockOf(undefined), { lang: "", code: "" });
  assert.equal(codeTextOf(null), "");
});
