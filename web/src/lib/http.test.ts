// http.ts 单测：分页参数、id 解析、分页体、Cookie 读取与 Set-Cookie 头格式。
// http.ts 依赖 next/server（仅 ok/fail/internalError 使用），本文件只测纯工具函数。

import assert from "node:assert/strict";
import { test } from "node:test";

import {
  anonCookieHeader,
  cookieOf,
  cpageFrom,
  emailOkCookieHeader,
  pageFrom,
  paged,
  parseId,
} from "@/lib/http";

test("pageFrom: 缺省/0/负数/非数字回退 1，正整数原样", () => {
  assert.equal(pageFrom(new URLSearchParams("")), 1);
  assert.equal(pageFrom(new URLSearchParams("page=3")), 3);
  assert.equal(pageFrom(new URLSearchParams("page=0")), 1);
  assert.equal(pageFrom(new URLSearchParams("page=-2")), 1);
  assert.equal(pageFrom(new URLSearchParams("page=abc")), 1);
});

test("cpageFrom: 规则同 pageFrom", () => {
  assert.equal(cpageFrom(new URLSearchParams("")), 1);
  assert.equal(cpageFrom(new URLSearchParams("cpage=2")), 2);
  assert.equal(cpageFrom(new URLSearchParams("cpage=0")), 1);
  assert.equal(cpageFrom(new URLSearchParams("cpage=-1")), 1);
  assert.equal(cpageFrom(new URLSearchParams("cpage=abc")), 1);
});

test("parseId: 正整数通过，其余 null", () => {
  assert.equal(parseId("1"), 1);
  assert.equal(parseId("42"), 42);
  assert.equal(parseId("1e3"), 1000);
  assert.equal(parseId("abc"), null);
  assert.equal(parseId("0"), null);
  assert.equal(parseId("-1"), null);
  assert.equal(parseId("12.5"), null);
  assert.equal(parseId(""), null);
  assert.equal(parseId(undefined), null);
});

test("paged: total 0 → totalPages 0，items/page 原样", () => {
  assert.deepEqual(paged<string>([], 1, 0), {
    items: [],
    page: 1,
    pageSize: 10,
    total: 0,
    totalPages: 0,
  });
});

test("paged: total 25 → pageSize 10、totalPages 3（向上取整）", () => {
  const items = ["a", "b"];
  const out = paged(items, 3, 25);
  assert.equal(out.pageSize, 10);
  assert.equal(out.totalPages, 3);
  assert.equal(out.total, 25);
  assert.equal(out.page, 3);
  assert.equal(out.items, items);
});

test("paged: total 恰为 pageSize 整数倍时不额外加页", () => {
  assert.equal(paged([], 1, 20).totalPages, 2);
  assert.equal(paged([], 1, 21).totalPages, 3);
});

function requestWithCookie(header: string | null): Request {
  const headers = header === null ? undefined : { cookie: header };
  return new Request("http://localhost/api/test", { headers });
}

test("cookieOf: 解析分号分隔的 cookie 并 URL 解码", () => {
  const request = requestWithCookie("a=1; b=hello%20world; c=3");
  assert.equal(cookieOf(request, "a"), "1");
  assert.equal(cookieOf(request, "b"), "hello world");
  assert.equal(cookieOf(request, "c"), "3");
});

test("cookieOf: 无 header / 无该键 → null，跳过无等号片段", () => {
  assert.equal(cookieOf(requestWithCookie(null), "a"), null);
  assert.equal(cookieOf(requestWithCookie("a=1; junk; b=2"), "b"), "2");
  assert.equal(cookieOf(requestWithCookie("a=1"), "missing"), null);
});

test("cookieOf: 解码异常回退原始值", () => {
  assert.equal(cookieOf(requestWithCookie("bad=%E0%A4%A"), "bad"), "%E0%A4%A");
});

test("anonCookieHeader: 固定属性 + secure 追加 Secure", () => {
  assert.equal(
    anonCookieHeader("abc123", false),
    "anon_id=abc123; Path=/; HttpOnly; SameSite=Lax; Max-Age=31536000",
  );
  assert.equal(
    anonCookieHeader("abc123", true),
    "anon_id=abc123; Path=/; HttpOnly; SameSite=Lax; Max-Age=31536000; Secure",
  );
});

test("emailOkCookieHeader: 值 encodeURIComponent，Max-Age 604800（7 天）", () => {
  assert.equal(
    emailOkCookieHeader("1700000000.YUBiLmNvbQ.deadbeef", false),
    "email_ok=1700000000.YUBiLmNvbQ.deadbeef; Path=/; HttpOnly; SameSite=Lax; Max-Age=604800",
  );
  assert.equal(
    emailOkCookieHeader("a b", true),
    "email_ok=a%20b; Path=/; HttpOnly; SameSite=Lax; Max-Age=604800; Secure",
  );
});
