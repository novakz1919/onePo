// Gravatar 单测：邮箱 → md5(trim+lower)；头像 URL 模板。

import assert from "node:assert/strict";
import { test } from "node:test";

import { avatarUrl, emailToHash } from "@/lib/gravatar";
import { md5Hex } from "@/lib/md5";

test("emailToHash: 空串等于空输入 MD5", () => {
  assert.equal(emailToHash(""), "d41d8cd98f00b204e9800998ecf8427e");
});

test("emailToHash: 大小写与首尾空白归一化", () => {
  const expected = md5Hex("a@b.com");
  assert.equal(emailToHash("A@B.COM"), expected);
  assert.equal(emailToHash("  a@b.com  "), expected);
  assert.equal(emailToHash("A@B.COM"), emailToHash("a@b.com"));
});

test("avatarUrl: 内含传入 hash 且为 gravatar identicon 96px", () => {
  const hash = emailToHash("A@B.COM");
  const url = avatarUrl(hash);
  assert.equal(url, `https://www.gravatar.com/avatar/${hash}?d=identicon&s=96`);
  assert.ok(url.includes(hash));
  assert.ok(url.startsWith("https://www.gravatar.com/avatar/"));
});
