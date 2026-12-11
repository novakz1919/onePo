// 头像/邮箱哈希单测：md5 口径、不透明 avatar_id 形状、下发路径、Gravatar 上游地址。

import assert from "node:assert/strict";
import { test } from "node:test";

import { DEFAULT_AVATAR_PATH } from "@/lib/default-avatar";
import { avatarPath, emailToHash, gravatarUpstreamUrl, isAvatarId, newAvatarId } from "@/lib/gravatar";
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

test("newAvatarId/isAvatarId: 32 位小写 hex，且与邮箱哈希无关联", () => {
  const ids = new Set(Array.from({ length: 20 }, () => newAvatarId()));
  assert.equal(ids.size, 20, "随机 id 不应重复");
  for (const id of ids) {
    assert.ok(isAvatarId(id), `${id} 应为 32 位小写 hex`);
    assert.match(id, /^[0-9a-f]{32}$/);
  }
  assert.ok(!isAvatarId("A".repeat(32)), "大写不接受");
  assert.ok(!isAvatarId("abc"), "长度不足不接受");
  assert.ok(!isAvatarId(""), "空串不接受");
});

test("avatarPath: 有 id 走本站反代；null/非法 id 回退默认 SVG", () => {
  const id = "0123456789abcdef0123456789abcdef";
  assert.equal(avatarPath(id), `/avatar/${id}`);
  assert.equal(avatarPath(null), DEFAULT_AVATAR_PATH);
  assert.equal(avatarPath(undefined), DEFAULT_AVATAR_PATH);
  assert.equal(avatarPath("not-an-id"), DEFAULT_AVATAR_PATH);
});

test("gravatarUpstreamUrl: 反代上游为 gravatar identicon 96px（仅服务端使用）", () => {
  const hash = emailToHash("A@B.COM");
  assert.equal(gravatarUpstreamUrl(hash), `https://www.gravatar.com/avatar/${hash}?d=identicon&s=96`);
});
