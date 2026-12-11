// 存量明文邮箱回填单测（SEC-006 Cron 路径）：限量、跨表、清空明文、无密钥不动数据、可重入。

import assert from "node:assert/strict";
import { test } from "node:test";

import { EMAIL_BACKFILL_PER_RUN, backfillEncryptedEmails } from "@/lib/email-backfill";
import { decryptEmail } from "@/lib/email-crypto";

const SECRET = "test-secret";

interface Row {
  id: number;
  email_plain: string | null;
  email_enc: string | null;
}

/** 轻量 D1 桩：内存表 + 只认本模块用到的两种语句（SELECT 限额 / UPDATE 加密并清空）。 */
function stubDb(seed: Record<"comments" | "messages", Row[]>) {
  const tables = { comments: seed.comments.map((r) => ({ ...r })), messages: seed.messages.map((r) => ({ ...r })) };
  const updates: { table: string; id: number; enc: string }[] = [];
  const db = {
    prepare(sql: string) {
      const table = sql.includes("comments") ? "comments" : "messages";
      return {
        bind(...params: unknown[]) {
          return {
            all: async () => {
              const limit = params[0] as number;
              const rows = tables[table]
                .filter((r) => r.email_plain !== null && r.email_enc === null)
                .slice(0, limit);
              return { results: rows.map((r) => ({ id: r.id, email_plain: r.email_plain })) };
            },
            run: async () => {
              const [enc, id] = params as [string, number];
              updates.push({ table, id, enc });
              const row = tables[table].find((r) => r.id === id) as Row;
              row.email_enc = enc;
              row.email_plain = null;
              return {};
            },
          };
        },
      };
    },
  };
  return { db, tables, updates };
}

test("backfillEncryptedEmails: 加密并清空明文，密文可解回原邮箱；返回本轮行数", async () => {
  const { db, tables } = stubDb({
    comments: [
      { id: 1, email_plain: "a@example.com", email_enc: null },
      { id: 2, email_plain: "b@example.com", email_enc: null },
    ],
    messages: [{ id: 3, email_plain: "c@example.com", email_enc: null }],
  });
  assert.equal(await backfillEncryptedEmails(db, SECRET), 3);
  for (const row of [...tables.comments, ...tables.messages]) {
    assert.equal(row.email_plain, null, "明文必须清空");
    assert.ok(row.email_enc?.startsWith("v1."), "落库为 v1 密文");
  }
  assert.equal(await decryptEmail(SECRET, tables.comments[0].email_enc), "a@example.com");
  assert.equal(await decryptEmail(SECRET, tables.messages[0].email_enc), "c@example.com");
});

test("backfillEncryptedEmails: 每轮限量（跨表共享额度），剩余行保持原样等下一轮", async () => {
  const { db, tables } = stubDb({
    comments: [1, 2, 3].map((id) => ({ id, email_plain: `c${id}@example.com`, email_enc: null })),
    messages: [{ id: 9, email_plain: "m@example.com", email_enc: null }],
  });
  assert.equal(await backfillEncryptedEmails(db, SECRET, 2), 2);
  assert.equal(tables.comments.filter((r) => r.email_plain === null).length, 2);
  assert.equal(tables.comments[2].email_plain, "c3@example.com", "超额度行原样保留");
  assert.equal(tables.messages[0].email_plain, "m@example.com", "额度用完则顺延，不处理 messages");
  // 下一轮接着做
  assert.equal(await backfillEncryptedEmails(db, SECRET, EMAIL_BACKFILL_PER_RUN), 2);
  assert.equal(tables.comments[2].email_enc?.startsWith("v1."), true);
  assert.equal(tables.messages[0].email_plain, null);
});

test("backfillEncryptedEmails: 无密钥/额度为 0 → 不改任何行（宁缺勿滥）", async () => {
  const { db, tables, updates } = stubDb({
    comments: [{ id: 1, email_plain: "a@example.com", email_enc: null }],
    messages: [],
  });
  assert.equal(await backfillEncryptedEmails(db, undefined), 0);
  assert.equal(await backfillEncryptedEmails(db, ""), 0);
  assert.equal(await backfillEncryptedEmails(db, SECRET, 0), 0);
  assert.equal(updates.length, 0);
  assert.equal(tables.comments[0].email_plain, "a@example.com");
});

test("backfillEncryptedEmails: 已有密文的行不会被重复选中（幂等）", async () => {
  const { db, tables } = stubDb({
    comments: [
      { id: 1, email_plain: null, email_enc: "v1.x.y" },
      { id: 2, email_plain: "b@example.com", email_enc: null },
    ],
    messages: [],
  });
  assert.equal(await backfillEncryptedEmails(db, SECRET), 1);
  assert.equal(tables.comments[0].email_enc, "v1.x.y", "已加密行不被覆盖");
  assert.equal(tables.comments[1].email_plain, null);
});
