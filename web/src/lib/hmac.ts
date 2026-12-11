// 服务端 HMAC-SHA256 签名工具（Web Crypto，无第三方依赖）。
// 用途：游客邮箱所有权 Cookie（email_ok）与验证码哈希（见 lib/visitor-verify.ts）。
// 同一密钥下按消息前缀做域分隔（`email_ok:` / `email_code:`），语义不重叠，
// 无法把一种用途的签名挪用到另一种。

/** HMAC-SHA256(key=secret, data=任意字符串) 的十六进制（小写 64 字符） */
export async function signHex(secret: string, data: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(data));
  return Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

