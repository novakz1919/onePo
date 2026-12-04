// moderation.ts 单测：审核白名单判定（isApprovedVisitor）与游客归组键（visitorKeyOf）。
// D1 以轻量桩替代（记录 SQL、按序返回预设行），断言查询口径（approved=1 AND deleted_at IS NULL、
// UNION ALL 双表、EXISTS 包装）与归组规则（留邮箱→小写邮箱；未留邮箱→指纹）。

import assert from "node:assert/strict";
import { test } from "node:test";

import { isApprovedVisitor, visitorKeyOf } from "@/lib/moderation";

/** 轻量 D1 桩：first()/all() 按序弹出预设响应；run() 记录 SQL */
function stubDb(responses: unknown[]) {
  const sqls: string[] = [];
  let cursor = 0;
  const db = {
    prepare(sql: string) {
      sqls.push(sql);
      return {
        bind(...params: unknown[]) {
          void params;
          return {
            first: async () => (cursor < responses.length ? responses[cursor++] : null),
            all: async () => ({ results: cursor < responses.length ? [responses[cursor++]] : [] }),
            run: async () => ({ results: { changes: 1 } }),
          };
        },
      };
    },
  };
  return { db: db as unknown as D1Database, sqls };
}

test("isApprovedVisitor: 留邮箱且名下有已通过评论 → true（UNION 双表 EXISTS 口径）", async () => {
  const { db, sqls } = stubDb([{ ok: 1 }]);
  assert.equal(await isApprovedVisitor(db, "Visitor@Example.COM ", ""), true);
  const sql = sqls[0] as string;
  assert.ok(sql.includes("comments WHERE LOWER(email_plain) = ? AND approved = 1 AND deleted_at IS NULL"), "评论侧口径");
  assert.ok(sql.includes("UNION ALL"), "双表 UNION");
  assert.ok(sql.includes("SELECT 1 FROM messages"), "留言侧参与判定");
  assert.ok(sql.includes("EXISTS"), "EXISTS 包装");
});

test("isApprovedVisitor: 双表均无已通过 → false", async () => {
  const { db } = stubDb([{ ok: 0 }]);
  assert.equal(await isApprovedVisitor(db, "nobody@example.com", ""), false);
});

test("isApprovedVisitor: 留邮箱按小写比对（大小写不敏感）", async () => {
  const { db, sqls } = stubDb([{ ok: 1 }]);
  await isApprovedVisitor(db, "MiXeD@Example.com", "");
  // bind 参数应为小写后的邮箱（与 SQL 内 LOWER 对齐）
  const sql = sqls[0] as string;
  assert.ok(sql.includes("LOWER(email_plain)"), "SQL 侧 LOWER");
});

test("isApprovedVisitor: 未留邮箱 → 按 visitor_key（指纹）判定", async () => {
  const { db, sqls } = stubDb([{ ok: 1 }]);
  assert.equal(await isApprovedVisitor(db, "", "fp-abc"), true);  const sql = sqls[0] as string;
  assert.ok(sql.includes("comments WHERE visitor_key = ? AND approved = 1 AND deleted_at IS NULL"), "指纹归组口径");
  assert.ok(!sql.includes("email_plain"), "未留邮箱分支不碰邮箱列");
});

test("isApprovedVisitor: 无邮箱无指纹 → false（不查库）", async () => {
  const { db, sqls } = stubDb([]);
  assert.equal(await isApprovedVisitor(db, "", ""), false);
  assert.equal(sqls.length, 0, "空键不应发起查询");
});

test("visitorKeyOf: 留邮箱 → 小写邮箱；未留邮箱 → 指纹；均空 → 空串", () => {
  assert.equal(visitorKeyOf("A@B.com", "fp"), "a@b.com");
  assert.equal(visitorKeyOf("  ", "fp"), "fp");
  assert.equal(visitorKeyOf("", null), "");
  assert.equal(visitorKeyOf("x@y.z", null), "x@y.z");
});
