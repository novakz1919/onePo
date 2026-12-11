// 默认头像单测：lib 常量与 public/default-avatar.svg 内容必须逐字一致（两处引用、一处真相）。

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { test } from "node:test";

import { DEFAULT_AVATAR_PATH, DEFAULT_AVATAR_SVG } from "@/lib/default-avatar";

test("默认头像：静态文件与 lib 常量一致（防改一处漏一处）", () => {
  const file = readFileSync(fileURLToPath(new URL("../../public/default-avatar.svg", import.meta.url)), "utf8");
  assert.equal(file.trim(), DEFAULT_AVATAR_SVG.trim());
  assert.equal(DEFAULT_AVATAR_PATH, "/default-avatar.svg");
});

test("默认头像：SVG 不含脚本（可安全内联/直出）", () => {
  assert.equal(/<script/i.test(DEFAULT_AVATAR_SVG), false);
  assert.equal(/on\w+\s*=/i.test(DEFAULT_AVATAR_SVG), false);
  assert.equal(/javascript:/i.test(DEFAULT_AVATAR_SVG), false);
});
