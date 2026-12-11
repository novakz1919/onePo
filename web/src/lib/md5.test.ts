// md5Hex 单测：RFC 1321 附录 A.5 测试向量 + Unicode UTF-8 输入。

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";

import { md5Hex } from "@/lib/md5";

const RFC1321_VECTORS: [string, string][] = [
  ["", "d41d8cd98f00b204e9800998ecf8427e"],
  ["a", "0cc175b9c0f1b6a831c399e269772661"],
  ["abc", "900150983cd24fb0d6963f7d28e17f72"],
  ["message digest", "f96b697d7cb7938d525a2f31aaf161d0"],
  ["abcdefghijklmnopqrstuvwxyz", "c3fcd3d76192e4007dfb496cca67e13b"],
  [
    "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789",
    "d174ab98d277d9f5a5611c2c9f419d9f",
  ],
  ["1234567890".repeat(8), "57edf4a22be3c955ac49da2e2107b67a"],
];

for (const [input, expected] of RFC1321_VECTORS) {
  test(`md5Hex RFC 1321 向量: ${input.length === 0 ? "<空串>" : input.slice(0, 24)}`, () => {
    assert.equal(md5Hex(input), expected);
  });
}

test("md5Hex 输出恒为 32 位小写 hex", () => {
  assert.match(md5Hex(""), /^[0-9a-f]{32}$/);
  assert.match(md5Hex("onePo"), /^[0-9a-f]{32}$/);
});

test("md5Hex Unicode 输入按 UTF-8 编码（与 node:crypto 对拍）", () => {
  const input = "你好，世界 🌍 onePo";
  const expected = createHash("md5").update(input, "utf8").digest("hex");
  const actual = md5Hex(input);
  assert.equal(actual, expected);
  assert.match(actual, /^[0-9a-f]{32}$/);
});

test("md5Hex 长输入跨越多个 64 字节块（与 node:crypto 对拍）", () => {
  const input = "x".repeat(1000);
  assert.equal(md5Hex(input), createHash("md5").update(input, "utf8").digest("hex"));
});
