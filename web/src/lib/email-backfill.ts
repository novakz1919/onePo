// 存量明文邮箱的加密回填（SEC-006，由 custom-worker.ts 的 Cron 每小时调用）。
//
// 为什么单独成模块：这段逻辑是「明文邮箱彻底消失」的唯一路径，必须在单测里可验证；
// 同时 custom-worker.ts 用相对路径引入（与 email-crypto 相同），保证 Cron 与 Next 侧同一实现在跑。
//
// 约束：每轮限量（默认 20 行、跨 comments/messages 共享额度），避免一次 Cron 打满 D1 写额度；
// 回填成功一行才置空该行 email_plain——中途失败的行下一轮会被重新选中（幂等）。

import { encryptEmail } from "./email-crypto";

/** 每轮最多回填行数（跨表共享） */
export const EMAIL_BACKFILL_PER_RUN = 20;

/** 回填顺序：评论在前、留言在后（额度被前面的表用完时后面的表顺延到下一轮） */
export const EMAIL_BACKFILL_TABLES = ["comments", "messages"] as const;

/** 本模块用到的 D1 最小接口（便于单测传轻量桩） */
export interface EmailBackfillDb {
  prepare(sql: string): {
    bind(...params: unknown[]): {
      all(): Promise<{ results?: unknown[] } | null>;
      run(): Promise<unknown>;
    };
  };
}

/**
 * 回填存量明文邮箱：每行加密后写 email_enc、清空 email_plain。
 * 返回本轮成功行数；无密钥（无法加密）或额度 ≤0 时直接返回 0，不改任何行。
 */
export async function backfillEncryptedEmails(
  db: EmailBackfillDb,
  secret: string | undefined,
  perRun: number = EMAIL_BACKFILL_PER_RUN,
): Promise<number> {
  if (!secret || perRun <= 0) return 0;
  let done = 0;
  for (const table of EMAIL_BACKFILL_TABLES) {
    if (done >= perRun) break;
    const rows = await db
      .prepare(`SELECT id, email_plain FROM ${table} WHERE email_plain IS NOT NULL AND email_enc IS NULL LIMIT ?`)
      .bind(perRun - done)
      .all();
    for (const row of (rows?.results ?? []) as { id: number; email_plain: string }[]) {
      const encrypted = await encryptEmail(secret, row.email_plain);
      if (!encrypted) continue;
      await db
        .prepare(`UPDATE ${table} SET email_enc = ?, email_plain = NULL WHERE id = ?`)
        .bind(encrypted, row.id)
        .run();
      done += 1;
    }
  }
  return done;
}
