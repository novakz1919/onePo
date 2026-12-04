// D1 访问层：Next-on-Workers 下获取绑定的唯一方式是 getCloudflareContext()。
// 时间列统一存 unix 毫秒整数，由 lib/json.ts 转 ISO 字符串输出。

import { getCloudflareContext } from "@opennextjs/cloudflare";

/** 获取 worker 绑定环境（类型见 env.d.ts 对 CloudflareEnv 的扩展） */
export async function getEnv(): Promise<CloudflareEnv> {
  const { env } = await getCloudflareContext();
  return env;
}

/** 查询多行；始终经 prepared statement 并调用 .bind()（空参数也传空数组） */
export async function queryAllOn<T>(db: D1Database, sql: string, params: unknown[]): Promise<T[]> {
  const result = await db.prepare(sql).bind(...params).all<T>();
  return result.results ?? [];
}

/** 查询单行（无结果返回 null） */
export async function queryOneOn<T>(db: D1Database, sql: string, params: unknown[]): Promise<T | null> {
  const row = await db.prepare(sql).bind(...params).first<T>();
  return row ?? null;
}

/** 执行写语句 */
export async function executeOn(db: D1Database, sql: string, params: unknown[]): Promise<D1Result> {
  return db.prepare(sql).bind(...params).run();
}

/** 当前 unix 毫秒时间戳 */
export function nowMs(): number {
  return Date.now();
}
