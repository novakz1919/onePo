// base64url 编解码（无依赖）：字节数组 ↔ URL/Cookie 安全字符串。
// 用于两处非 JSON 载体：邮箱验证 Cookie（lib/visitor-verify.ts，UTF-8 文本）与
// 邮箱密文（lib/email-crypto.ts，二进制 IV/密文）。

/** 字节数组 → base64url（去掉 `=` 填充，`+`/`/` 换成 `-`/`_`） */
export function toBase64Url(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** base64url → 字节数组；非法输入返回 null（调用方按「格式非法」处理） */
export function fromBase64Url(input: string): Uint8Array | null {
  try {
    const normalized = input.replace(/-/g, "+").replace(/_/g, "/");
    const pad = normalized.length % 4 === 0 ? "" : "=".repeat(4 - (normalized.length % 4));
    const bin = atob(normalized + pad);
    return Uint8Array.from(bin, (ch) => ch.charCodeAt(0));
  } catch {
    return null;
  }
}

/** UTF-8 文本 → base64url（邮箱里的 + / = 等字符不适合直接进 Cookie） */
export function encodeBase64UrlText(text: string): string {
  return toBase64Url(new TextEncoder().encode(text));
}

/** base64url → UTF-8 文本；非法/空串返回 null */
export function decodeBase64UrlText(input: string): string | null {
  const bytes = fromBase64Url(input);
  if (!bytes) return null;
  const text = new TextDecoder().decode(bytes);
  return text.length > 0 ? text : null;
}
