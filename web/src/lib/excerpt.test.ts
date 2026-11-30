// 摘要单测：Markdown → 纯文本，只在完整句处收尾（时间线/RSS/metadata 三处同源）。

import assert from "node:assert/strict";
import { test } from "node:test";

import { EXCERPT_MAX_CHARS, excerptOf, plainTextOf, sentenceUnits } from "@/lib/excerpt";

test("plainTextOf: 去媒体语法与 Markdown 标记，保留段落换行", () => {
  const md = [
    "# 标题",
    "",
    "看这张图很大：",
    "",
    "![山](https://cdn.example/a.webp)",
    "",
    "> 引用一句",
    "",
    "- 列表项 **加粗** 与 `代码`",
    "",
    "链接 [文字](https://example.com)，结尾。",
  ].join("\n");
  assert.equal(
    plainTextOf(md),
    "标题\n看这张图很大：\n引用一句\n列表项 加粗 与 代码\n链接 文字，结尾。",
  );
});

test("plainTextOf: 代码块整段去掉、行内 HTML 去掉、空 md → 空串", () => {
  assert.equal(plainTextOf("前文。\n\n```ts\nconst a = 1;\n```\n\n后文。"), "前文。\n后文。");
  assert.equal(plainTextOf("a <b>粗</b> c"), "a 粗 c");  assert.equal(plainTextOf(""), "");
  assert.equal(plainTextOf("![只有图](https://cdn.example/a.png)"), "");
});

test("sentenceUnits: 句末标点与换行都是边界，单元自带结尾换行", () => {
  assert.deepEqual(sentenceUnits("甲。乙！\n丙？丁"), ["甲。", "乙！\n", "丙？", "丁"]);
  assert.deepEqual(sentenceUnits(""), []);
});

test("excerptOf: 在完整句处收尾，不截半句", () => {
  const first = "甲".repeat(10) + "。"; // 11 字
  const second = "乙".repeat(30) + "。"; // 31 字
  const third = "丙".repeat(25) + "。"; // 26 字：11+31+26 > 66，整句丢弃
  assert.equal(excerptOf(first + second + third), first + second);
});

test("excerptOf: 超预算时整句丢弃（宁可少一行，也不切半句）", () => {
  const first = "一".repeat(EXCERPT_MAX_CHARS - 1) + "。";
  const md = `${first}第二句会被丢掉。`;
  assert.equal(excerptOf(md), first);
});

test("excerptOf: 首句本身超预算也完整保留", () => {
  const long = "超长单句".repeat(30) + "。第二句不应出现。";
  assert.equal(excerptOf(long), "超长单句".repeat(30) + "。");
});

test("excerptOf: 没有句末标点的段落按整段保留（列表/短句风格）", () => {
  assert.equal(excerptOf("- Workers 处理 SSR\n- D1 存数据"), "Workers 处理 SSR\nD1 存数据");
});

test("plainTextOf: 表格整行不进摘要，只留表格外的正文", () => {
  const md = [
    "对比一下：",
    "",
    "| 方案 | 月费 | 结论 |",
    "| --- | ---: | :---: |",
    "| Cloudflare | $0 | 已迁移 |",
    "| Vercel | $20 | 备选 |",
    "",
    "就这些。",
  ].join("\n");
  assert.equal(plainTextOf(md), "对比一下：\n就这些。");
  assert.equal(excerptOf(md), "对比一下：\n就这些。");
  assert.equal(plainTextOf("| a | b |\n| --- | --- |\n| 1 | 2 |"), "");
  assert.equal(excerptOf("| a | b |\n| --- | --- |\n| 1 | 2 |"), "");
});

test("excerptOf: 标题式 Markdown 头不进入摘要、媒体帖摘要为空", () => {
  assert.equal(excerptOf("# 标题\n\n正文一句。"), "标题\n正文一句。");
  assert.equal(excerptOf("![图](https://cdn.example/a.png)"), "");
  assert.equal(excerptOf(""), "");
});
