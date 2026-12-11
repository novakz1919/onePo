// visitor-verify.ts 单测：邮箱验证 Cookie 的签发/校验（以 node:crypto + Buffer base64url 为独立 oracle）
// 与验证码生成/哈希/尝试次数判定。
// 关键断言：Cookie 不可伪造、不可换邮箱复用、不可过期后使用；验证码哈希带服务端密钥且归一化邮箱。

import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { test } from "node:test";

import { signHex } from "@/lib/hmac";
import {
  EMAIL_CODE_MAX_ATTEMPTS,
  EMAIL_OK_COOKIE,
  EMAIL_OK_TTL_SECONDS,
  createEmailCode,
  decideEmailCodeAttempt,
  deleteEmailCodes,
  emailOkSetCookie,
  hashEmailCode,
  makeEmailCode,
  readVerifiedEmail,
  signingSecret,
  type EmailCodeRow,
} from "@/lib/visitor-verify";

const SECRET = "test-secret-value";
/** 与生产同形的 env（只用到 TURNSTILE_SECRET） */
const ENV = { TURNSTILE_SECRET: SECRET } as unknown as CloudflareEnv;

function requestWith(headers?: Record<string, string>, url = "https://site.example/post/1"): Request {
  return new Request(url, { headers });
}

function requestWithCookie(cookie: string, url = "https://site.example/post/1"): Request {
  return requestWith({ cookie }, url);
}

/** 独立实现：`${exp}.${base64url(email)}.${HMAC(secret, `email_ok:exp:email`)}` */
function oracleCookie(secret: string, exp: number, email: string): string {
  const sig = createHmac("sha256", secret).update(`email_ok:${exp}:${email}`).digest("hex");
  const b64 = Buffer.from(email, "utf8").toString("base64url");
  return `${exp}.${b64}.${sig}`;
}

/** 从 Set-Cookie 头里取 Cookie 值（`email_ok=<v>; Path=/...`） */
function cookieValueOf(header: string): string {
  const body = header.slice(0, header.indexOf(";"));
  const eq = body.indexOf("=");
  return decodeURIComponent(body.slice(eq + 1));
}

function nowSec(): number {
  return Math.floor(Date.now() / 1000);
}

test("signingSecret: 未配置/空串 → null（邮箱验证整体不可用，fail closed）", () => {
  assert.equal(signingSecret({} as CloudflareEnv), null);
  assert.equal(signingSecret({ TURNSTILE_SECRET: "" } as unknown as CloudflareEnv), null);
  assert.equal(signingSecret(ENV), SECRET);
});

test("makeEmailCode: 恒为 6 位数字（含前导零），多次生成有差异", () => {
  const seen = new Set<string>();
  for (let i = 0; i < 200; i++) {
    const code = makeEmailCode();
    assert.match(code, /^\d{6}$/, `非法验证码 ${code}`);
    seen.add(code);
  }
  assert.ok(seen.size > 1, "验证码应随机，不应恒定");
});

test("hashEmailCode: 与 node:crypto 对拍（域分隔前缀 + 归一化邮箱）", async () => {
  const expected = createHmac("sha256", SECRET).update(`email_code:a@b.com:123456`).digest("hex");
  assert.equal(await hashEmailCode(SECRET, " A@B.com ", "123456"), expected);
  assert.match(await hashEmailCode(SECRET, "a@b.com", "123456"), /^[0-9a-f]{64}$/);
});

test("decideEmailCodeAttempt: 无行/过期/次数用尽/哈希不符/通过 五类", () => {
  const now = 1_000_000;
  const row = (patch: Partial<EmailCodeRow> = {}): EmailCodeRow => ({
    id: 1,
    email: "a@b.com",
    code_hash: "h",
    attempts: 0,
    expires_at: now + 1_000,
    created_at: now - 1_000,
    ...patch,
  });
  assert.equal(decideEmailCodeAttempt(null, "h", now), "expired");
  assert.equal(decideEmailCodeAttempt(row({ expires_at: now }), "h", now), "expired");
  assert.equal(decideEmailCodeAttempt(row({ attempts: EMAIL_CODE_MAX_ATTEMPTS }), "h", now), "locked");
  assert.equal(decideEmailCodeAttempt(row(), "other", now), "mismatch");
  assert.equal(decideEmailCodeAttempt(row(), "h", now), "ok");
});

test("emailOkSetCookie: 7 天有效期 + HttpOnly + 按协议追加 Secure，值可被自身验签", async () => {
  const header = await emailOkSetCookie(ENV, requestWith(), "A@B.com");
  assert.ok(header);
  assert.ok(header.startsWith(`${EMAIL_OK_COOKIE}=`), "Cookie 名");
  assert.ok(header.includes("HttpOnly"), "HttpOnly");
  assert.ok(header.includes("SameSite=Lax"), "SameSite");
  assert.ok(header.includes(`Max-Age=${EMAIL_OK_TTL_SECONDS}`), "Max-Age 7 天");
  assert.ok(header.includes("; Secure"), "https 请求应带 Secure");

  const exp = Number(cookieValueOf(header).slice(0, cookieValueOf(header).indexOf(".")));
  assert.ok(Math.abs(exp - (nowSec() + EMAIL_OK_TTL_SECONDS)) <= 2, "exp = now + 7 天");

  // 值本身可被 readVerifiedEmail 接受，且邮箱归一化为小写
  const email = await readVerifiedEmail(requestWithCookie(`email_ok=${cookieValueOf(header)}`), ENV);
  assert.equal(email, "a@b.com");

  // http 请求不追加 Secure（本地开发）
  const plain = await emailOkSetCookie(ENV, requestWith(undefined, "http://localhost/x"), "a@b.com");
  assert.ok(plain);
  assert.ok(!plain.includes("; Secure"));
});

test("readVerifiedEmail: 与独立 oracle 互相印证（签发格式契约）", async () => {
  const exp = nowSec() + 3600;
  const cookie = oracleCookie(SECRET, exp, "visitor@example.com");
  assert.equal(await readVerifiedEmail(requestWithCookie(`email_ok=${cookie}`), ENV), "visitor@example.com");
});

test("readVerifiedEmail: 换邮箱/换密钥/改签名/过期 一律拒绝（不可伪造与挪用）", async () => {
  const exp = nowSec() + 3600;
  const cookie = oracleCookie(SECRET, exp, "visitor@example.com");
  const [, b64, sig] = cookie.split(".");
  const forgedEmail = Buffer.from("attacker@example.com", "utf8").toString("base64url");

  // 把邮箱段换成别人的：签名仍覆盖旧邮箱，失配
  assert.equal(await readVerifiedEmail(requestWithCookie(`email_ok=${exp}.${forgedEmail}.${sig}`), ENV), null);
  // 换密钥（模拟别的站点伪造）
  const otherSecret = oracleCookie("other-secret", exp, "visitor@example.com");
  assert.equal(await readVerifiedEmail(requestWithCookie(`email_ok=${otherSecret}`), ENV), null);
  // 改签名
  const flipped = (sig[0] === "0" ? "1" : "0") + sig.slice(1);
  assert.equal(await readVerifiedEmail(requestWithCookie(`email_ok=${exp}.${b64}.${flipped}`), ENV), null);
  // 过期
  const expired = oracleCookie(SECRET, nowSec() - 1, "visitor@example.com");
  assert.equal(await readVerifiedEmail(requestWithCookie(`email_ok=${expired}`), ENV), null);
  // 无 Cookie / 无密钥 / 形状非法
  assert.equal(await readVerifiedEmail(requestWith(), ENV), null);
  assert.equal(await readVerifiedEmail(requestWithCookie(`email_ok=${cookie}`), {} as CloudflareEnv), null);
  assert.equal(await readVerifiedEmail(requestWithCookie("email_ok=junk"), ENV), null);
  assert.equal(await readVerifiedEmail(requestWithCookie(`email_ok=${exp}.${b64}`), ENV), null);
});

test("emailOkSetCookie: 空邮箱 / 无密钥 → null（不下发）", async () => {
  assert.equal(await emailOkSetCookie(ENV, requestWith(), "   "), null);
  assert.equal(await emailOkSetCookie({} as CloudflareEnv, requestWith(), "a@b.com"), null);
});

/** 轻量 D1 桩：记录 SQL 与绑定参数，first() 按序返回预设行 */
function stubDb(responses: unknown[] = []) {
  const calls: { sql: string; params: unknown[] }[] = [];
  let cursor = 0;
  const db = {
    prepare(sql: string) {
      return {
        bind(...params: unknown[]) {
          calls.push({ sql, params });
          return {
            first: async () => (cursor < responses.length ? responses[cursor++] : null),
            all: async () => ({ results: [] }),
            run: async () => ({ results: { changes: 1 } }),
          };
        },
      };
    },
  };
  return { db: db as unknown as D1Database, calls };
}

test("createEmailCode: 先删同邮箱旧码再插入（含过期时间 = now + 10 分钟）", async () => {
  const { db, calls } = stubDb();
  await createEmailCode(db, " A@B.com ", "hash-1", 1_000_000);
  assert.equal(calls.length, 2);
  assert.match(calls[0].sql, /^DELETE FROM email_codes WHERE email = \?/);
  assert.deepEqual(calls[0].params, ["a@b.com"]);
  assert.match(calls[1].sql, /^INSERT INTO email_codes/);
  assert.deepEqual(calls[1].params, ["a@b.com", "hash-1", 1_000_000 + 10 * 60 * 1000, 1_000_000]);
});

test("deleteEmailCodes: 按归一化邮箱作废", async () => {
  const { db, calls } = stubDb();
  await deleteEmailCodes(db, " A@B.com ");
  assert.deepEqual(calls[0].params, ["a@b.com"]);
});

test("signHex: 域分隔前缀不互相挪用（email_ok 与 email_code 的签名不可互换）", async () => {
  assert.notEqual(await signHex(SECRET, "123"), await signHex(SECRET, "email_ok:123:a@b.com"));
  assert.notEqual(
    await signHex(SECRET, "email_ok:123:a@b.com"),
    await signHex(SECRET, "email_code:123:a@b.com"),
  );
});
