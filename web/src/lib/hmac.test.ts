// hmac.ts 单测：以 node:crypto createHmac 为独立 oracle 对拍签名。
// （ts_ok 免验 Cookie 移除后，signExpHex / verifyExpSig 一并删除，只剩通用原语 signHex。）

import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { test } from "node:test";

import { signHex } from "@/lib/hmac";

/** 任意消息的 oracle（signHex 用） */
function oracleData(secret: string, data: string): string {
  return createHmac("sha256", secret).update(data).digest("hex");
}

const SECRET = "test-secret-value";

// signHex 是 email_ok Cookie 与验证码哈希的公共签名原语：任意消息（含冒号分隔的域前缀）
test("signHex: 任意消息与 node:crypto 对拍", async () => {
  for (const data of ["", "123", "email_ok:1700000000:a@b.com", "email_code:a@b.com:123456", "邮箱🔑"]) {
    assert.equal(await signHex(SECRET, data), oracleData(SECRET, data), `data=${data}`);
  }
});

test("signHex: 输出 64 位小写 hex；Unicode 密钥同样与 oracle 一致", async () => {
  const sig = await signHex("密钥🔑", "email_ok:123:a@b.com");
  assert.equal(sig, oracleData("密钥🔑", "email_ok:123:a@b.com"));
  assert.match(sig, /^[0-9a-f]{64}$/);
});

// WebCrypto 拒绝零长度 HMAC 密钥（node:crypto 允许），故 secret 必须非空。
test("signHex: 空密钥被底层 WebCrypto 拒绝", async () => {
  await assert.rejects(() => signHex("", "x"));
});
