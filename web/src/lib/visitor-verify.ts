// 游客邮箱所有权验证（SEC-001 整改）：验证码签发/校验 + 服务端签名 Cookie。
//
// 设计要点（为什么用 Cookie 而不是「邮箱名下是否有已审核内容」当信任根）：
//  - 自填邮箱是不可验证的标识符，任何人知道某位老访客的邮箱即可冒用其身份（自动审核绕过、
//    头像冒用、approved 字段探测）。这里把「此浏览器已证明拥有该邮箱」交给服务端签名的 Cookie 承载，
//    邮箱 + 有效期都在 HMAC 签名消息内，客户端无法伪造、改邮箱复用或延期使用。
//  - Cookie 值形如 `${exp}.${base64url(email)}.${sig}`；sig = HMAC-SHA256(TURNSTILE_SECRET,
//    `email_ok:${exp}:${email}`)。b64(email) 不是权威来源：校验时用它重算签名，任何改动都会失配。
//  - 7 天滑动有效期：命中有效 Cookie 时由调用方重新签发（页面访问 /api/public/site 与发表时各续期
//    一次），访客在有效期内回访即自动延期。
//  - 验证码：6 位数字，落库只存 HMAC（带服务端密钥，库泄露也无法离线枚举出码），10 分钟有效，
//    同邮箱 60 秒重发冷却；按邮箱的每小时 5 封上限走 lib/rate.ts 的 `emailCodeHourly` bucket
//    （独立于 IP 维度，换 IP 也不能对同一邮箱刷码），单个验证码错 5 次作废。
//  - 签名密钥复用 TURNSTILE_SECRET（生产必需 secret，不新增部署项）；未配置时邮箱验证整体不可用
//    （与「人机验证未配置」一致，fail closed），公开写接口按 SMTP 未配置的降级路径处理。

import { decodeBase64UrlText, encodeBase64UrlText } from "@/lib/base64url";
import { executeOn, queryOneOn } from "@/lib/db";
import { cookieOf, emailOkCookieHeader, isSecureRequest } from "@/lib/http";
import { signHex } from "@/lib/hmac";
import { normalizeEmail } from "@/lib/validate";

/** 验证码有效期：10 分钟 */
export const EMAIL_CODE_TTL_MS = 10 * 60 * 1000;
/** 同邮箱重发冷却：60 秒 */
export const EMAIL_RESEND_COOLDOWN_MS = 60 * 1000;
/** 单个验证码允许的错误次数（达到即作废） */
export const EMAIL_CODE_MAX_ATTEMPTS = 5;
/** 邮箱验证 Cookie 有效期（秒）：7 天，命中即滑动续期 */
export const EMAIL_OK_TTL_SECONDS = 7 * 24 * 60 * 60;
/** Cookie 名（HttpOnly；值不可自造，见文件头） */
export const EMAIL_OK_COOKIE = "email_ok";

/**
 * 签名密钥：复用 TURNSTILE_SECRET。
 * 返回值 null = 未配置（调用方按「邮箱验证不可用」处理，fail closed）。
 */
export function signingSecret(env: CloudflareEnv): string | null {
  const secret = env.TURNSTILE_SECRET;
  return secret ? secret : null;
}

/** 邮箱验证 Cookie 的签名（域分隔前缀避免与 ts_ok / 验证码哈希互相挪用） */
function signEmailOk(secret: string, exp: number, email: string): Promise<string> {
  return signHex(secret, `email_ok:${exp}:${email}`);
}

/** 组装 Cookie 值 `${exp}.${base64url(email)}.${sig}`（base64url 编解码见 lib/base64url.ts） */
function packCookieValue(exp: number, email: string, sig: string): string {
  return `${exp}.${encodeBase64UrlText(email)}.${sig}`;
}

interface ParsedCookie {
  exp: number;
  email: string;
  sig: string;
}

/** 解析 Cookie 值（只做形状校验，不验签） */
function unpackCookieValue(raw: string): ParsedCookie | null {
  const first = raw.indexOf(".");
  if (first <= 0) return null;
  const second = raw.indexOf(".", first + 1);
  if (second <= 0) return null;
  const exp = Number(raw.slice(0, first));
  if (!Number.isInteger(exp)) return null;
  const email = decodeBase64UrlText(raw.slice(first + 1, second));
  if (!email) return null;
  const sig = raw.slice(second + 1);
  if (!/^[0-9a-f]{64}$/.test(sig)) return null;
  return { exp, email: normalizeEmail(email), sig };
}

/**
 * 读取请求里的邮箱验证 Cookie：未配置密钥 / 无 Cookie / 形状非法 / 已过期 / 签名不符 一律 null。
 * 返回值为归一化邮箱（Cookie 声称且经签名覆盖的邮箱）。
 */
export async function readVerifiedEmail(request: Request, env: CloudflareEnv): Promise<string | null> {
  const secret = signingSecret(env);
  if (!secret) return null;
  const raw = cookieOf(request, EMAIL_OK_COOKIE);
  if (!raw) return null;
  const parsed = unpackCookieValue(raw);
  if (!parsed) return null;
  if (parsed.exp < Math.floor(Date.now() / 1000)) return null;
  const expected = await signEmailOk(secret, parsed.exp, parsed.email);
  // 比较对象是「服务端重算值」与「客户端提交值」：攻击者只能经 HTTP 观察结果，无法在进程内做
  // 时序测量，故普通 === 即可（与 lib/hmac.ts 中 ts_ok 的判定同理）。
  if (expected !== parsed.sig) return null;
  return parsed.email;
}

/**
 * 签发（或滑动续期）邮箱验证 Cookie 头：7 天有效期，HttpOnly，Path=/。
 * 返回 null = 未配置密钥或邮箱为空（调用方不下发）。
 */
export async function emailOkSetCookie(
  env: CloudflareEnv,
  request: Request,
  email: string,
): Promise<string | null> {
  const secret = signingSecret(env);
  if (!secret) return null;
  const normalized = normalizeEmail(email);
  if (!normalized) return null;
  const exp = Math.floor(Date.now() / 1000) + EMAIL_OK_TTL_SECONDS;
  const sig = await signEmailOk(secret, exp, normalized);
  return emailOkCookieHeader(packCookieValue(exp, normalized, sig), isSecureRequest(request));
}

/** 6 位数字验证码（crypto 随机，含前导零） */
export function makeEmailCode(): string {
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  return String(buf[0] % 1_000_000).padStart(6, "0");
}

/** 验证码哈希：HMAC-SHA256(secret, `email_code:<email>:<code>`)（库内不存明文） */
export function hashEmailCode(secret: string, email: string, code: string): Promise<string> {
  return signHex(secret, `email_code:${normalizeEmail(email)}:${code}`);
}

/** email_codes 行形状 */
export interface EmailCodeRow {
  id: number;
  email: string;
  code_hash: string;
  attempts: number;
  expires_at: number;
  created_at: number;
}

/** 校验结论：ok = 通过；expired/locked = 该验证码已不可用；mismatch = 码不对（可重试） */
export type EmailCodeDecision = "ok" | "expired" | "locked" | "mismatch";

/**
 * 判定一次校验尝试（纯函数，不发语句）：无行/过期/次数用尽/哈希不符 四类。
 * 顺序有意：先判可用性再判哈希，避免「已作废的码」被当成可重试。
 */
export function decideEmailCodeAttempt(
  row: EmailCodeRow | null,
  expectedHash: string,
  now: number,
): EmailCodeDecision {
  if (!row) return "expired";
  if (row.expires_at <= now) return "expired";
  if (row.attempts >= EMAIL_CODE_MAX_ATTEMPTS) return "locked";
  if (row.code_hash !== expectedHash) return "mismatch";
  return "ok";
}

/** 某邮箱最新一条验证码（无则 null） */
export async function latestEmailCode(db: D1Database, email: string): Promise<EmailCodeRow | null> {
  return queryOneOn<EmailCodeRow>(
    db,
    "SELECT * FROM email_codes WHERE email = ? ORDER BY id DESC LIMIT 1",
    [normalizeEmail(email)],
  );
}

/** 写入新验证码：先删该邮箱旧行（同一邮箱同时只有一条有效码），再插入 */
export async function createEmailCode(
  db: D1Database,
  email: string,
  codeHash: string,
  now: number,
): Promise<void> {
  const normalized = normalizeEmail(email);
  await executeOn(db, "DELETE FROM email_codes WHERE email = ?", [normalized]);
  await executeOn(
    db,
    "INSERT INTO email_codes (email, code_hash, attempts, expires_at, created_at) VALUES (?, ?, 0, ?, ?)",
    [normalized, codeHash, now + EMAIL_CODE_TTL_MS, now],
  );
}

/** 删除该邮箱的全部验证码（作废） */
export async function deleteEmailCodes(db: D1Database, email: string): Promise<void> {
  await executeOn(db, "DELETE FROM email_codes WHERE email = ?", [normalizeEmail(email)]);
}

/** 删除单条验证码（校验成功或次数用尽） */
export async function deleteEmailCode(db: D1Database, id: number): Promise<void> {
  await executeOn(db, "DELETE FROM email_codes WHERE id = ?", [id]);
}

/** 失败尝试计数 +1 */
export async function bumpEmailCodeAttempts(db: D1Database, id: number): Promise<void> {
  await executeOn(db, "UPDATE email_codes SET attempts = attempts + 1 WHERE id = ?", [id]);
}
