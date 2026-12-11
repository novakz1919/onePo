// insertComment / insertMessage 的审核判定矩阵（SEC-001 的核心不变量）：
//   isAdmin                              → approved = 1（不查白名单）
//   未验证邮箱（emailVerified=false）    → approved = 0，且**不查白名单**（自填邮箱不得当身份用）
//   已验证 + 该邮箱名下有已通过内容      → approved = 1
//   已验证 + 无历史                      → approved = 0
// 另断言（SEC-006）：
//   - 归组键 visitor_key 写入的是邮箱哈希（不再落明文邮箱），且白名单查询用同一哈希；
//   - 邮箱只落 email_enc 密文列（明文列留空，除非调用方明确给出明文降级值）；
//   - 每行发放 32 位小写 hex 的不透明 avatar_id（SEC-003）。
// D1 以轻量桩替代：拦截 INSERT 记录绑定参数，拦截白名单 EXISTS 查询返回预设值。

import assert from "node:assert/strict";
import { test } from "node:test";

import { insertComment } from "@/lib/comments";
import { insertMessage } from "@/lib/messages";

interface StubRecord {
  sqls: string[];
  /** INSERT 的绑定参数（同一用例多次插入时为多组） */
  inserts: unknown[][];
}

/** 轻量 D1 桩：INSERT ... RETURNING * 回传一行；白名单 EXISTS 查询返回 historyOk */
function stubDb(historyOk: boolean): { db: D1Database; rec: StubRecord } {
  const rec: StubRecord = { sqls: [], inserts: [] };
  const db = {
    prepare(sql: string) {
      rec.sqls.push(sql);
      return {
        bind(...params: unknown[]) {
          return {
            first: async () => (sql.includes("EXISTS") ? { ok: historyOk ? 1 : 0 } : null),
            all: async () => ({ results: [] }),
            run: async () => {
              if (sql.includes("INSERT INTO")) rec.inserts.push(params);
              return { results: [{ id: 1 }], meta: { last_row_id: 1 }, success: true };
            },
          };
        },
      };
    },
  };
  return { db: db as unknown as D1Database, rec };
}

const EMAIL_HASH = "0123456789abcdef0123456789abcdef";
const EMAIL_ENC = "v1.AAAAAAAAAAAAAAAA.BBBBBBBBBBBBBBBBBBBBBB";

const commentInput = {
  postId: 7,
  parentId: null,
  replyToId: null,
  name: "游客",
  emailHash: EMAIL_HASH,
  emailEnc: EMAIL_ENC,
  emailPlain: null,
  website: null,
  md: "hi",
};

const messageInput = {
  name: "游客",
  emailHash: EMAIL_HASH,
  emailEnc: EMAIL_ENC,
  emailPlain: null,
  website: null,
  md: "hi",
  parentId: null,
  replyToId: null,
};

/** comments 绑定参数下标：
 *  post_id,parent_id,reply_to_id,name,email_hash,email_enc,email_plain,visitor_key,avatar_id,website,md,is_admin,approved,created_at */
const COMMENT_APPROVED_IDX = 12;
const COMMENT_KEY_IDX = 7;
const COMMENT_EMAIL_ENC_IDX = 5;
const COMMENT_EMAIL_PLAIN_IDX = 6;
const COMMENT_AVATAR_IDX = 8;
/** messages 绑定参数下标：
 *  name,email_hash,email_enc,email_plain,visitor_key,avatar_id,website,md,parent_id,reply_to_id,is_admin,approved,created_at */
const MESSAGE_APPROVED_IDX = 11;
const MESSAGE_KEY_IDX = 4;
const MESSAGE_EMAIL_ENC_IDX = 2;
const MESSAGE_EMAIL_PLAIN_IDX = 3;
const MESSAGE_AVATAR_IDX = 5;

test("insertComment: 站长 → approved=1 且不查白名单", async () => {
  const { db, rec } = stubDb(false);
  await insertComment(db, { ...commentInput, emailVerified: false, isAdmin: true });
  assert.equal(rec.inserts[0][COMMENT_APPROVED_IDX], 1);
  assert.ok(!rec.sqls.some((s) => s.includes("EXISTS")), "站长内容不应查白名单");
});

test("insertComment: 未验证邮箱 → approved=0，且不查白名单（自填邮箱不能当身份）", async () => {
  const { db, rec } = stubDb(true); // 即使库里有历史，也不能自动通过
  await insertComment(db, { ...commentInput, emailVerified: false, isAdmin: false });
  assert.equal(rec.inserts[0][COMMENT_APPROVED_IDX], 0);
  assert.ok(!rec.sqls.some((s) => s.includes("EXISTS")), "未验证时不得查询白名单");
});

test("insertComment: 已验证 + 名下有已通过内容 → approved=1", async () => {
  const { db, rec } = stubDb(true);
  await insertComment(db, { ...commentInput, emailVerified: true, isAdmin: false });
  assert.equal(rec.inserts[0][COMMENT_APPROVED_IDX], 1);
  assert.ok(rec.sqls.some((s) => s.includes("EXISTS")));
});

test("insertComment: 已验证 + 无历史 → approved=0（需人工审核）", async () => {
  const { db, rec } = stubDb(false);
  await insertComment(db, { ...commentInput, emailVerified: true, isAdmin: false });
  assert.equal(rec.inserts[0][COMMENT_APPROVED_IDX], 0);
});

test("insertComment: visitor_key = 邮箱哈希、邮箱只落密文、avatar_id 为 32 位 hex（SEC-003/006）", async () => {
  const { db, rec } = stubDb(false);
  await insertComment(db, { ...commentInput, emailVerified: true, isAdmin: false });
  assert.equal(rec.inserts[0][COMMENT_KEY_IDX], EMAIL_HASH, "归组键不得是明文邮箱");
  assert.equal(rec.inserts[0][COMMENT_EMAIL_ENC_IDX], EMAIL_ENC, "密文列写入");
  assert.equal(rec.inserts[0][COMMENT_EMAIL_PLAIN_IDX], null, "明文列留空");
  assert.match(String(rec.inserts[0][COMMENT_AVATAR_IDX]), /^[0-9a-f]{32}$/);
});

test("insertComment: 无法加密时降级写明文列（本地/缺密钥），归组键仍是哈希", async () => {
  const { db, rec } = stubDb(false);
  await insertComment(db, {
    ...commentInput,
    emailEnc: null,
    emailPlain: "visitor@example.com",
    emailVerified: false,
    isAdmin: false,
  });
  assert.equal(rec.inserts[0][COMMENT_EMAIL_ENC_IDX], null);
  assert.equal(rec.inserts[0][COMMENT_EMAIL_PLAIN_IDX], "visitor@example.com");
  assert.equal(rec.inserts[0][COMMENT_KEY_IDX], EMAIL_HASH);
});

test("insertComment: 站长行不参与游客归组（visitor_key 为 null）", async () => {
  const { db, rec } = stubDb(false);
  await insertComment(db, { ...commentInput, emailVerified: false, isAdmin: true });
  assert.equal(rec.inserts[0][COMMENT_KEY_IDX], null);
});

test("insertMessage: 站长 → approved=1 且不查白名单", async () => {
  const { db, rec } = stubDb(false);
  await insertMessage(db, { ...messageInput, emailVerified: false, isAdmin: true });
  assert.equal(rec.inserts[0][MESSAGE_APPROVED_IDX], 1);
  assert.ok(!rec.sqls.some((s) => s.includes("EXISTS")), "站长内容不应查白名单");
});

test("insertMessage: 未验证邮箱 → approved=0，且不查白名单", async () => {
  const { db, rec } = stubDb(true);
  await insertMessage(db, { ...messageInput, emailVerified: false, isAdmin: false });
  assert.equal(rec.inserts[0][MESSAGE_APPROVED_IDX], 0);
  assert.ok(!rec.sqls.some((s) => s.includes("EXISTS")), "未验证时不得查询白名单");
});

test("insertMessage: 已验证 + 名下有已通过内容 → approved=1", async () => {
  const { db, rec } = stubDb(true);
  await insertMessage(db, { ...messageInput, emailVerified: true, isAdmin: false });
  assert.equal(rec.inserts[0][MESSAGE_APPROVED_IDX], 1);
});

test("insertMessage: 已验证 + 无历史 → approved=0，且 visitor_key=邮箱哈希 + 密文/头像列", async () => {
  const { db, rec } = stubDb(false);
  await insertMessage(db, { ...messageInput, emailVerified: true, isAdmin: false });
  assert.equal(rec.inserts[0][MESSAGE_APPROVED_IDX], 0);
  assert.equal(rec.inserts[0][MESSAGE_KEY_IDX], EMAIL_HASH);
  assert.equal(rec.inserts[0][MESSAGE_EMAIL_ENC_IDX], EMAIL_ENC);
  assert.equal(rec.inserts[0][MESSAGE_EMAIL_PLAIN_IDX], null);
  assert.match(String(rec.inserts[0][MESSAGE_AVATAR_IDX]), /^[0-9a-f]{32}$/);
});
