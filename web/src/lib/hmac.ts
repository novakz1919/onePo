// 服务端 HMAC-SHA256 签名工具（Web Crypto，无第三方依赖）。
// 用途：Turnstile 免验 Cookie（ts_ok）的 `${exp}.${sig}` 签发与校验。

/** HMAC-SHA256(key=secret, data=String(exp)) 的十六进制（小写 64 字符） */
export async function signExpHex(secret: string, exp: number): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(String(exp)));
  return Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/**
 * 校验 `${exp}.${sig}`：exp 为整数且未过期，sig 为 64 位小写 hex，且与重算值一致。
 * 签名比较用普通 ===：比较对象是「服务端重算值」与「客户端提交值」，
 * 攻击者只能经 HTTP 观察结果，无法在进程内做时序测量，时序攻击不适用。
 */
export async function verifyExpSig(secret: string, value: string | null): Promise<boolean> {
  if (!value) return false;
  const dot = value.indexOf(".");
  if (dot <= 0) return false;
  const expRaw = value.slice(0, dot);
  const sig = value.slice(dot + 1);
  const exp = Number(expRaw);
  if (!Number.isInteger(exp) || exp < Math.floor(Date.now() / 1000)) return false;
  if (!/^[0-9a-f]{64}$/.test(sig)) return false;
  return (await signExpHex(secret, exp)) === sig;
}
