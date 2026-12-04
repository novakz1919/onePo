// hmac.ts 单测：以 node:crypto createHmac 为独立 oracle 对拍签名；
// 校验路径覆盖正常/过期/篡改/格式错误四类。

import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { test } from "node:test";

import { signExpHex, verifyExpSig } from "@/lib/hmac";

/** 契约 oracle：HMAC-SHA256(key=secret, data=String(exp)) 的 hex */
function oracle(secret: string, exp: number): string {
  return createHmac("sha256", secret).update(String(exp)).digest("hex");
}

const SECRET = "test-secret-value";

test("signExpHex: 与 node:crypto 对拍（常规 exp）", async () => {
  for (const exp of [0, 1, 1700000000, 4102444800]) {
    assert.equal(await signExpHex(SECRET, exp), oracle(SECRET, exp), `exp=${exp}`);
  }
});

// WebCrypto 拒绝零长度 HMAC 密钥（node:crypto 允许），故 secret 必须非空。
test("signExpHex: 空密钥被底层 WebCrypto 拒绝", async () => {
  await assert.rejects(() => signExpHex("", 1700000000));
});

test("signExpHex: Unicode 密钥与 64 位小写 hex 输出", async () => {
  const sig = await signExpHex("密钥🔑", 123);
  assert.equal(sig, oracle("密钥🔑", 123));
  assert.match(sig, /^[0-9a-f]{64}$/);
});

test("verifyExpSig: 自己签发的未过期值通过", async () => {
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const sig = await signExpHex(SECRET, exp);
  assert.equal(await verifyExpSig(SECRET, `${exp}.${sig}`), true);
});

test("verifyExpSig: 已过期（exp 早于当前秒）拒绝", async () => {
  const exp = Math.floor(Date.now() / 1000) - 1;
  const sig = await signExpHex(SECRET, exp);
  assert.equal(await verifyExpSig(SECRET, `${exp}.${sig}`), false);
});

test("verifyExpSig: 签名篡改/换 exp/换密钥拒绝", async () => {
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const sig = await signExpHex(SECRET, exp);
  const flipped = (sig[0] === "0" ? "1" : "0") + sig.slice(1);
  assert.equal(await verifyExpSig(SECRET, `${exp}.${flipped}`), false);
  assert.equal(await verifyExpSig(SECRET, `${exp}.${await signExpHex(SECRET, exp + 1)}`), false);
  assert.equal(await verifyExpSig("other-secret", `${exp}.${sig}`), false);
});

test("verifyExpSig: 格式错误（null/空/无点/非整数 exp）拒绝", async () => {
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const sig = await signExpHex(SECRET, exp);
  assert.equal(await verifyExpSig(SECRET, null), false);
  assert.equal(await verifyExpSig(SECRET, ""), false);
  assert.equal(await verifyExpSig(SECRET, sig), false);
  assert.equal(await verifyExpSig(SECRET, `.${sig}`), false);
  assert.equal(await verifyExpSig(SECRET, `abc.${sig}`), false);
  assert.equal(await verifyExpSig(SECRET, `1.5.${sig}`), false);
});

test("verifyExpSig: 签名段非 hex 或长度错拒绝", async () => {
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const sig = await signExpHex(SECRET, exp);
  assert.equal(await verifyExpSig(SECRET, `${exp}.${sig.slice(0, -1)}`), false); // 63 字符
  assert.equal(await verifyExpSig(SECRET, `${exp}.${sig}0`), false); // 65 字符
  assert.equal(await verifyExpSig(SECRET, `${exp}.${sig.toUpperCase()}`), false); // 大写 hex
  assert.equal(await verifyExpSig(SECRET, `${exp}.${"g".repeat(64)}`), false); // 非 hex
});
