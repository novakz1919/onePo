import assert from "node:assert/strict";
import test from "node:test";
import { insertMediaMd } from "@/components/composer";

const URL_A = "/img/content/a.webp";
const MD_A = `![图片](${URL_A})`;

test("插入到空正文：不加前后空行，媒体本身就是独立块", () => {
  const r = insertMediaMd("", 0, 0, MD_A);
  assert.equal(r.value, MD_A);
  assert.equal(r.caret, MD_A.length);
});

test("插入到正文末尾：补一个空行，避免图片内联进上面那段文字", () => {
  const r = insertMediaMd("你好", 2, 2, MD_A);
  assert.equal(r.value, `你好\n\n${MD_A}`);
});

test("插入到光标处（行中间）：前后都补空行，后续文字仍独立成段", () => {
  const r = insertMediaMd("前文后文", 2, 2, MD_A);
  assert.equal(r.value, `前文\n\n${MD_A}\n\n后文`);
});

test("已经有空行分隔时不重复补（连续插入两张图仍并排成组）", () => {
  const first = insertMediaMd("你好", 2, 2, MD_A);
  const second = insertMediaMd(first.value, first.value.length, first.value.length, MD_A);
  assert.equal(second.value, `你好\n\n${MD_A}\n\n${MD_A}`);
});

test("光标停在一个空行上：只补到「恰好空一行」", () => {
  const r = insertMediaMd("前文\n", 3, 3, MD_A);
  assert.equal(r.value, `前文\n\n${MD_A}`);
});
