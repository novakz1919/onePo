// 游客邮箱列的加密存储（SEC-006）：AES-256-GCM，密钥由 TURNSTILE_SECRET 经 HMAC-SHA256 域分隔派生。
//
// 为什么复用 TURNSTILE_SECRET：它已是生产必填 secret（见 docs/DEPLOY.md），派生即可，不新增部署项；
// 代价是轮换它会同时让存量加密邮箱不可解——只影响「回复/审核通过」的邮件通知，不影响展示与鉴权。
//
// 存储格式：`v1.<base64url(iv)>.<base64url(ciphertext)>`（12 字节随机 IV + 16 字节 GCM tag）。
// 读取兼容：非 `v1.` 前缀的值一律视为历史明文（`email_plain` 列）并原样返回——存量行由 Cron
// 分批加密回填（custom-worker.ts 的 backfillEncryptedEmails），回填完成后不再有明文邮箱。
//
// 本文件不依赖任何项目内别名/模块（只 import ./base64url）：custom-worker.ts 直接相对路径引入它，
// 确保 Cron 回填与 Next 侧使用同一套加解密实现。

import { fromBase64Url, toBase64Url } from "./base64url";

const PREFIX = "v1.";
const IV_BYTES = 12;

const encoder = new TextEncoder();
const decoder = new TextDecoder();

/** 派生 AES-GCM 密钥：HMAC-SHA256(TURNSTILE_SECRET, "email_enc:v1") 的 32 字节 */
async function encryptionKey(secret: string): Promise<CryptoKey> {
  const hmacKey = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, [
    "sign",
  ]);
  const raw = await crypto.subtle.sign("HMAC", hmacKey, encoder.encode("email_enc:v1"));
  return crypto.subtle.importKey("raw", raw, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
}

/** 加密邮箱（空串 → null，表示没有邮箱可存）；密钥为空时返回 null（调用方降级存明文列） */
export async function encryptEmail(secret: string, email: string): Promise<string | null> {
  const plain = email.trim();
  if (!plain || !secret) return null;
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const key = await encryptionKey(secret);
  const cipher = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, encoder.encode(plain));
  return `${PREFIX}${toBase64Url(iv)}.${toBase64Url(new Uint8Array(cipher))}`;
}

/**
 * 解密邮箱；历史明文（无 `v1.` 前缀）原样返回。
 * 密文损坏/密钥不匹配/格式非法 → null（绝不在发信路径上把密文当邮箱用）。
 */
export async function decryptEmail(secret: string, stored: string | null | undefined): Promise<string | null> {
  if (!stored) return null;
  if (!stored.startsWith(PREFIX)) return stored;
  if (!secret) return null;
  const rest = stored.slice(PREFIX.length);
  const dot = rest.indexOf(".");
  if (dot <= 0) return null;
  const iv = fromBase64Url(rest.slice(0, dot));
  const cipher = fromBase64Url(rest.slice(dot + 1));
  if (!iv || !cipher) return null;
  try {
    const key = await encryptionKey(secret);
    // 复制成独立 ArrayBuffer 视图：满足 BufferSource 的 ArrayBuffer 约束（与 lib 版本无关）
    const plain = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: new Uint8Array(iv) },
      key,
      new Uint8Array(cipher),
    );
    return decoder.decode(plain);
  } catch {
    return null;
  }
}
