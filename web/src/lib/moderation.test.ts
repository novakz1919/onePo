// moderation.ts 单测：审核白名单判定（isApprovedVisitor，SEC-006 后只按邮箱哈希）。
// D1 以轻量桩替代（记录 SQL、按序返回预设行），断言查询口径（approved=1 AND deleted_at IS NULL、
// 双表 UNION ALL、EXISTS 包装、email_hash 精确匹配、不再出现明文列）与「空哈希不查库」。
// 注意：白名单只对已验证邮箱生效——验证与否由 insertComment/insertMessage 决定
// （emailVerified 为 false 时强制 approved=0），本函数本身不做归属校验。

import assert from "node:assert/strict";
import { test } from "node:test";

import { isApprovedVisitor } from "@/lib/moderation";

/** 轻量 D1 桩：first()/all() 按序弹出预设响应；bind 参数被记录 */
function stubDb(responses: unknown[]) {
  const sqls: string[] = [];
  const params: unknown[][] = [];
  let cursor = 0;
  const db = {
    prepare(sql: string) {
      sqls.push(sql);
      return {
        bind(...bound: unknown[]) {
          params.push(bound);
          return {
            first: async () => (cursor < responses.length ? responses[cursor++] : null),
            all: async () => ({ results: cursor < responses.length ? [responses[cursor++]] : [] }),
            run: async () => ({ results: { changes: 1 } }),
          };
        },
      };
    },
  };
  return { db: db as unknown as D1Database, sqls, params };
}

const HASH = "0123456789abcdef0123456789abcdef";

test("isApprovedVisitor: 邮箱名下有已通过评论 → true（双表 EXISTS，按 email_hash 精确匹配）", async () => {
  const { db, sqls, params } = stubDb([{ ok: 1 }]);
  assert.equal(await isApprovedVisitor(db, HASH), true);
  const sql = sqls[0] as string;
  assert.ok(sql.includes("email_hash = ? AND approved = 1 AND deleted_at IS NULL"), "口径：哈希 + 已通过 + 未删除");
  assert.ok(sql.includes("UNION ALL"), "双表 UNION");
  assert.ok(sql.includes("SELECT 1 FROM messages"), "留言侧参与判定");
  assert.ok(sql.includes("EXISTS"), "EXISTS 包装");
  assert.ok(!sql.includes("email_plain"), "SEC-006：不得再用明文邮箱比对");
  assert.ok(!sql.includes("visitor_key"), "SEC-006：白名单只认哈希，不依赖归组键");
  // 两侧各一个占位，绑定值即传入的哈希
  assert.deepEqual(params[0], [HASH, HASH]);
});

test("isApprovedVisitor: 双表均无已通过 → false", async () => {
  const { db } = stubDb([{ ok: 0 }]);
  assert.equal(await isApprovedVisitor(db, HASH), false);
});

test("isApprovedVisitor: 哈希为空 → false 且不查库（站长内容/异常输入）", async () => {
  const { db, sqls } = stubDb([]);
  assert.equal(await isApprovedVisitor(db, ""), false);
  assert.equal(sqls.length, 0, "空键不应发起查询");
});
