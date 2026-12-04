// notify.ts 单测：通知写入 SQL 口径（unread 恒 1）、60s/24h 去重查询、摘要截断。
// D1 以轻量桩替代，断言 SQL 语句与参数语义（不依赖真实数据库）。

import assert from "node:assert/strict";
import { test } from "node:test";

import { addNotification, commentSnippet, hasRecentNotification, likeSnippet } from "@/lib/notify";

interface RecordedCall {
  sql: string;
  params: unknown[];
}

/** 轻量 D1 桩：记录全部 SQL 与参数；first() 返回预设行 */
function stubDb(firstRow: unknown) {
  const calls: RecordedCall[] = [];
  const db = {
    prepare(sql: string) {
      return {
        bind(...params: unknown[]) {
          calls.push({ sql, params });
          return {
            first: async () => firstRow,
            all: async () => ({ results: [] }),
            run: async () => ({ results: { changes: 1 } }),
          };
        },
      };
    },
  };
  return { db: db as unknown as D1Database, calls };
}

const ENV = { DB: null as unknown as D1Database } as CloudflareEnv;

test("addNotification: INSERT 口径（unread 字面 1、字段齐全）", async () => {
  const { db, calls } = stubDb(null);
  const env = { ...ENV, DB: db };
  await addNotification(env, {
    type: "comment",
    postId: 42,
    actorName: "小明",
    snippet: "好文章",
    visitorKey: "a@b.com",
  });
  assert.equal(calls.length, 1, "一次写入");
  const { sql, params } = calls[0] as RecordedCall;
  assert.ok(sql.startsWith("INSERT INTO notifications"), "INSERT 通知表");
  assert.ok(sql.includes("VALUES (?, ?, ?, ?, ?, 1, ?)"), "unread 字面 1（游客通知恒未读）");
  assert.equal(params.length, 6, "六个参数");
  assert.deepEqual(params.slice(0, 5), ["comment", 42, "小明", "好文章", "a@b.com"]);
  assert.equal(typeof params[5], "number", "created_at 为毫秒时间戳");
});

test("hasRecentNotification: 去重键口径（type+post+actor，IS 处理 NULL 相等）", async () => {
  const { db, calls } = stubDb({ x: 1 });
  const env = { ...ENV, DB: db };
  const row = await hasRecentNotification(env, { type: "like", postId: 7, actorName: null }, 24 * 3600 * 1000);
  assert.equal(row, true, "窗口内有记录 → 去重生效");
  const { sql, params } = calls[0] as RecordedCall;
  assert.ok(sql.includes("type = ? AND post_id = ? AND actor_name IS ? AND created_at > ?"), "去重键 + 窗口下界");
  assert.ok(sql.includes("LIMIT 1"), "存在性查询");
  assert.deepEqual(params.slice(0, 3), ["like", 7, null]);
  assert.equal(typeof params[3], "number", "nowMs()-windowMs");
});

test("hasRecentNotification: 窗口内无记录 → false", async () => {
  const { db } = stubDb(null);
  const env = { ...ENV, DB: db };
  assert.equal(await hasRecentNotification(env, { type: "comment", postId: 1, actorName: "小明" }, 60_000), false);
});

test("commentSnippet/likeSnippet: 截断口径", () => {
  const long = "字".repeat(500);
  assert.equal(commentSnippet(long).length, 120, "评论摘要 120 字");
  assert.equal(commentSnippet("短"), "短");
  assert.equal(likeSnippet(long).length, 80, "点赞摘要 80 字");
  assert.equal(likeSnippet("   "), "图片", "空内容回退「图片」");
  assert.equal(likeSnippet(""), "图片");
});
