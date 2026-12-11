// 邮箱加密单测（SEC-006）：AES-GCM 往返、格式前缀、篡改/换密钥不可解、历史明文兼容、空值。

import assert from "node:assert/strict";
import { test } from "node:test";

import { decryptEmail, encryptEmail } from "@/lib/email-crypto";

const SECRET = "test-turnstile-secret";

test("encryptEmail/decryptEmail: 往返一致，且密文带 v1. 前缀与随机 IV", async () => {
  const a = await encryptEmail(SECRET, "Visitor@Example.COM");
  const b = await encryptEmail(SECRET, "Visitor@Example.COM");
  assert.ok(a && b);
  assert.ok(a.startsWith("v1."), "格式版本前缀");
  assert.notEqual(a, b, "每次随机 IV，同一邮箱密文不同（抗比对）");
  assert.equal(await decryptEmail(SECRET, a), "Visitor@Example.COM");
  assert.equal(await decryptEmail(SECRET, b), "Visitor@Example.COM");
  // 明文不应出现在密文里
  assert.equal(a.includes("Visitor"), false);
  assert.equal(a.toLowerCase().includes("example"), false);
});

test("decryptEmail: 换密钥/篡改密文 → null（绝不回落到密文当邮箱）", async () => {
  const enc = (await encryptEmail(SECRET, "a@b.com")) as string;
  assert.equal(await decryptEmail("another-secret", enc), null, "密钥不同不可解");
  const parts = enc.split(".");
  const tampered = `${parts[0]}.${parts[1]}.${parts[2].replace(/.$/, (c) => (c === "A" ? "B" : "A"))}`;
  assert.equal(await decryptEmail(SECRET, tampered), null, "GCM tag 校验失败");
  assert.equal(await decryptEmail(SECRET, "v1.!!!"), null, "格式非法");
});

test("encryptEmail: 空邮箱/空密钥 → null；首尾空白归一化", async () => {
  assert.equal(await encryptEmail(SECRET, ""), null);
  assert.equal(await encryptEmail(SECRET, "   "), null);
  assert.equal(await encryptEmail("", "a@b.com"), null);
  const enc = (await encryptEmail(SECRET, "  a@b.com  ")) as string;
  assert.equal(await decryptEmail(SECRET, enc), "a@b.com");
});

test("decryptEmail: 历史明文（无 v1. 前缀）原样返回，兼容存量 email_plain", async () => {
  assert.equal(await decryptEmail(SECRET, "legacy@example.com"), "legacy@example.com");
  assert.equal(await decryptEmail(SECRET, null), null);
  assert.equal(await decryptEmail(SECRET, ""), null);
});
