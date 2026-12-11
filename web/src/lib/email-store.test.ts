// 邮箱列读写单测（SEC-006）：有密钥 → 只写密文；缺密钥 → 退化为明文列；读取优先密文、兼容历史明文。

import assert from "node:assert/strict";
import { test } from "node:test";

import { emailColumnsFor, emailOfRow } from "@/lib/email-store";

const ENV = { TURNSTILE_SECRET: "test-secret" } as unknown as CloudflareEnv;
const NO_SECRET_ENV = {} as unknown as CloudflareEnv;

test("emailColumnsFor: 有密钥 → 只落密文（明文列恒 null），空邮箱两列皆空", async () => {
  const cols = await emailColumnsFor(ENV, "Visitor@Example.com ");
  assert.ok(cols.emailEnc?.startsWith("v1."));
  assert.equal(cols.emailPlain, null);
  assert.deepEqual(await emailColumnsFor(ENV, "  "), { emailEnc: null, emailPlain: null });
});

test("emailColumnsFor: 缺密钥 → 退化为明文列（不丢通知能力），不产生明文+密文双写", async () => {
  const cols = await emailColumnsFor(NO_SECRET_ENV, "a@b.com");
  assert.equal(cols.emailEnc, null);
  assert.equal(cols.emailPlain, "a@b.com");
});

test("emailOfRow: 密文优先解密；历史明文行回退；解不开 → null", async () => {
  const cols = await emailColumnsFor(ENV, "a@b.com");
  assert.equal(await emailOfRow(ENV, { email_enc: cols.emailEnc, email_plain: null }), "a@b.com");
  // 历史行：只有明文列
  assert.equal(await emailOfRow(ENV, { email_enc: null, email_plain: "legacy@example.com" }), "legacy@example.com");
  // 有密文但密钥不匹配：不得回落到明文（历史明文可能已被置空），直接 null
  assert.equal(
    await emailOfRow(NO_SECRET_ENV, { email_enc: cols.emailEnc, email_plain: "legacy@example.com" }),
    null,
  );
  assert.equal(await emailOfRow(ENV, {}), null);
});
