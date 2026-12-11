// base64url 单测：二进制/UTF-8 往返、非法输入返回 null。

import assert from "node:assert/strict";
import { test } from "node:test";

import { decodeBase64UrlText, encodeBase64UrlText, fromBase64Url, toBase64Url } from "@/lib/base64url";

test("base64url: 字节往返（0x00-0xFF 全字节）", () => {
  const bytes = Uint8Array.from({ length: 256 }, (_, i) => i);
  const encoded = toBase64Url(bytes);
  assert.match(encoded, /^[A-Za-z0-9_-]+$/, "只能是 URL 安全字符且无填充");
  assert.deepEqual(fromBase64Url(encoded), bytes);
});

test("base64url: 文本往返（含 + / = 与中文，Cookie 安全）", () => {
  for (const text of ["a+b/c=d", "üser@example.com", "中文邮箱@例子.公司", ""]) {
    const encoded = encodeBase64UrlText(text);
    assert.match(encoded, /^[A-Za-z0-9_-]*$/);
    assert.equal(encoded.includes("+"), false);
    assert.equal(encoded.includes("/"), false);
    assert.equal(encoded.includes("="), false);
    // 空串编码为空串，解码按 null 处理（调用方视为「无值」）
    assert.equal(decodeBase64UrlText(encoded), text.length > 0 ? text : null);
  }
});

test("base64url: 非法输入返回 null 而不是抛错", () => {
  assert.equal(fromBase64Url("!!!!"), null);
  assert.equal(decodeBase64UrlText("A"), null);
});
