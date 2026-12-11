// 邮箱列的读写入口（SEC-006）：把「密钥来自 env」与「行形状兼容」收敛在一处，
// 避免每个调用点都各自处理 email_enc / email_plain 的先后关系。
//
// 写：能加密就只存密文（email_plain 恒空）；缺密钥（未配置 TURNSTILE_SECRET）时退化为
//     存明文列——与整改前一致，不丢「回复通知」能力，也让本地/降级环境不因缺 secret 而失效。
// 读：密文优先解密；历史行（只有 email_plain）回退明文；解不开返回 null（绝不把密文当邮箱发信）。

import { decryptEmail, encryptEmail } from "@/lib/email-crypto";

export interface EmailColumns {
  /** AES-GCM 密文（`v1.…`）；未配置密钥或邮箱为空时 null */
  emailEnc: string | null;
  /** 历史明文列；仅在无法加密时写入（新数据恒 null） */
  emailPlain: string | null;
}

/** 写库用：得出 (email_enc, email_plain) 两列的值 */
export async function emailColumnsFor(env: CloudflareEnv, email: string): Promise<EmailColumns> {
  const trimmed = email.trim();
  if (!trimmed) return { emailEnc: null, emailPlain: null };
  const enc = await encryptEmail(env.TURNSTILE_SECRET ?? "", trimmed);
  return enc ? { emailEnc: enc, emailPlain: null } : { emailEnc: null, emailPlain: trimmed };
}

/** 读单行邮箱（邮件通知用）：密文优先，历史行回退明文列；解不开/为空 → null */
export async function emailOfRow(
  env: CloudflareEnv,
  row: { email_enc?: string | null; email_plain?: string | null },
): Promise<string | null> {
  if (row.email_enc) {
    const email = await decryptEmail(env.TURNSTILE_SECRET ?? "", row.email_enc);
    return email?.trim() || null;
  }
  return row.email_plain?.trim() || null;
}
