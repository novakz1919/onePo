// admin.ts 单测：verifyAccessJwt 以 node:crypto 生成的 RSA 密钥对为独立 oracle——
// 本地生成 JWKS + 签名 JWT，桩 fetchJwks（模块级 fetch），覆盖正常/过期/aud/iss/nbf/alg/签名/kid 全部分支；
// 另覆盖 isCrossSiteRequest 跨站判定（CSRF 防线入口）。

import assert from "node:assert/strict";
import { generateKeyPairSync, sign, createPrivateKey } from "node:crypto";
import { before, test } from "node:test";

import { isCrossSiteRequest, verifyAccessJwt } from "@/lib/admin";

const TEAM_DOMAIN = "team.example";
const AUDIENCE = "test-audience";

interface TestKey {
  kid: string;
  /** JWKS 公钥条目（kty/use/n/e） */
  jwk: { kty: "RSA"; kid: string; use: "sig"; alg: "RS256"; n: string; e: string };
  privateKey: ReturnType<typeof createPrivateKey>;
}

/** 生成测试 RSA 密钥对（2048），JWK 编解码与 WebCrypto 互通 */
async function makeKey(kid: string): Promise<TestKey> {
  const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const pub = (await publicKey.export({ format: "jwk" })) as { kty: string; n: string; e: string };
  const priv = (await privateKey.export({ format: "jwk" })) as { kty: string; n: string; e: string; d: string };
  return {
    kid,
    jwk: { kty: "RSA", kid, use: "sig", alg: "RS256", n: pub.n, e: pub.e },
    privateKey: createPrivateKey({ key: priv, format: "jwk" }),
  };
}

let KEY: TestKey;
before(async () => {
  KEY = await makeKey("test-kid-1");
});

function b64url(input: Buffer | string): string {
  return Buffer.from(input).toString("base64url");
}

/** 组装 RS256 JWT（header/payload 字面 JSON，签名由 node:crypto RSA-SHA256 完成） */
function makeJwt(payload: Record<string, unknown>, opts: { kid?: string; alg?: string; signWith?: TestKey } = {}): string {
  const header = { alg: opts.alg ?? "RS256", typ: "JWT", kid: opts.kid ?? KEY.kid };
  const data = `${b64url(JSON.stringify(header))}.${b64url(JSON.stringify(payload))}`;
  const sig = sign("sha256", Buffer.from(data), opts.signWith?.privateKey ?? KEY.privateKey);
  return `${data}.${b64url(sig)}`;
}

/** 桩 fetchJwks（模块内 fetch）：返回指定 JWKS；originalFetch 恢复用 */
function stubJwks(keys: unknown[], onFetch: (url: string) => Response | Promise<Response>) {
  const original = globalThis.fetch;
  globalThis.fetch = ((url: string | URL | Request) => {
    assert.ok(typeof url === "string" && url.includes("/cdn-cgi/access/certs"), `fetch 应只请求 JWKS 端点，实际: ${String(url)}`);
    return onFetch(String(url));
  }) as typeof fetch;
  return () => {
    globalThis.fetch = original;
  };
}

const FUTURE_EXP = Math.floor(Date.now() / 1000) + 3600;

test("verifyAccessJwt: JWKS 拉取失败 → fail closed（jwks）", async () => {
  const restore = stubJwks([KEY.jwk], () => new Response("boom", { status: 500 }));
  try {
    assert.equal(await verifyAccessJwt(makeJwt({ exp: FUTURE_EXP, aud: AUDIENCE, iss: `https://${TEAM_DOMAIN}` }), TEAM_DOMAIN, AUDIENCE), "jwks");
  } finally {
    restore();
  }
});

test("verifyAccessJwt: 全套有效断言 → null（正常路径）", async () => {
  const restore = stubJwks([KEY.jwk], () => Response.json({ keys: [KEY.jwk] }));
  try {
    assert.equal(await verifyAccessJwt(makeJwt({ exp: FUTURE_EXP, aud: AUDIENCE, iss: `https://${TEAM_DOMAIN}` }), TEAM_DOMAIN, AUDIENCE), null);
  } finally {
    restore();
  }
});

test("verifyAccessJwt: exp 过期 → exp", async () => {
  const restore = stubJwks([KEY.jwk], () => Response.json({ keys: [KEY.jwk] }));
  try {
    const expired = makeJwt({ exp: Math.floor(Date.now() / 1000) - 10, aud: AUDIENCE, iss: `https://${TEAM_DOMAIN}` });
    assert.equal(await verifyAccessJwt(expired, TEAM_DOMAIN, AUDIENCE), "exp");
    const missingExp = makeJwt({ aud: AUDIENCE, iss: `https://${TEAM_DOMAIN}` });
    assert.equal(await verifyAccessJwt(missingExp, TEAM_DOMAIN, AUDIENCE), "exp");
  } finally {
    restore();
  }
});

test("verifyAccessJwt: aud 不匹配（字符串/数组/缺失）→ aud", async () => {
  const restore = stubJwks([KEY.jwk], () => Response.json({ keys: [KEY.jwk] }));
  try {
    const iss = `https://${TEAM_DOMAIN}`;
    assert.equal(await verifyAccessJwt(makeJwt({ exp: FUTURE_EXP, aud: "other", iss }), TEAM_DOMAIN, AUDIENCE), "aud");
    assert.equal(await verifyAccessJwt(makeJwt({ exp: FUTURE_EXP, aud: [AUDIENCE, "x"], iss }), TEAM_DOMAIN, "nomatch"), "aud");
    assert.equal(await verifyAccessJwt(makeJwt({ exp: FUTURE_EXP, iss }), TEAM_DOMAIN, AUDIENCE), "aud");
  } finally {
    restore();
  }
});

test("verifyAccessJwt: iss 非团队域 → iss", async () => {
  const restore = stubJwks([KEY.jwk], () => Response.json({ keys: [KEY.jwk] }));
  try {
    assert.equal(await verifyAccessJwt(makeJwt({ exp: FUTURE_EXP, aud: AUDIENCE, iss: "https://evil.example" }), TEAM_DOMAIN, AUDIENCE), "iss");
    assert.equal(await verifyAccessJwt(makeJwt({ exp: FUTURE_EXP, aud: AUDIENCE }), TEAM_DOMAIN, AUDIENCE), "iss");
  } finally {
    restore();
  }
});

test("verifyAccessJwt: nbf 在未来 → nbf", async () => {
  const restore = stubJwks([KEY.jwk], () => Response.json({ keys: [KEY.jwk] }));
  try {
    const future = Math.floor(Date.now() / 1000) + 7200;
    assert.equal(await verifyAccessJwt(makeJwt({ exp: FUTURE_EXP + 10800, aud: AUDIENCE, iss: `https://${TEAM_DOMAIN}`, nbf: future }), TEAM_DOMAIN, AUDIENCE), "nbf");
  } finally {
    restore();
  }
});

test("verifyAccessJwt: alg 声称 HS256/缺 kid → header 拒绝", async () => {
  const restore = stubJwks([KEY.jwk], () => Response.json({ keys: [KEY.jwk] }));
  try {
    const iss = `https://${TEAM_DOMAIN}`;
    const payload = { exp: FUTURE_EXP, aud: AUDIENCE, iss };
    assert.equal(await verifyAccessJwt(makeJwt(payload, { alg: "HS256" }), TEAM_DOMAIN, AUDIENCE), "header:alg:HS256");
    assert.equal(await verifyAccessJwt(makeJwt(payload, { kid: "" }), TEAM_DOMAIN, AUDIENCE), "header:kid:string");
    // kid 缺失：单键 JWKS 下按可用密钥校验通过（多键环境由 Access 保证 kid 存在）
    assert.equal(await verifyAccessJwt(makeJwt(payload, { kid: undefined as unknown as string }), TEAM_DOMAIN, AUDIENCE), null);
  } finally {
    restore();
  }
});

test("verifyAccessJwt: kid 未知 → nokey；签名篡改 → sigverify", async () => {
  const restore = stubJwks([KEY.jwk], () => Response.json({ keys: [KEY.jwk] }));
  try {
    const iss = `https://${TEAM_DOMAIN}`;
    const payload = { exp: FUTURE_EXP, aud: AUDIENCE, iss };
    assert.equal(await verifyAccessJwt(makeJwt(payload, { kid: "unknown-kid" }), TEAM_DOMAIN, AUDIENCE), "nokey");
    const parts = makeJwt(payload).split(".");
    const tampered = `${parts[0]}.${parts[1]}.${b64url("x".repeat(256))}`;
    assert.equal(await verifyAccessJwt(tampered, TEAM_DOMAIN, AUDIENCE), "sigverify");
    const flipped = `${parts[0]}.${parts[1]}.${parts[2].slice(0, -2)}${parts[2].slice(-2) === "AA" ? "BB" : "AA"}`;
    assert.equal(await verifyAccessJwt(flipped, TEAM_DOMAIN, AUDIENCE), "sigverify");
  } finally {
    restore();
  }
});

test("isCrossSiteRequest: 跨站判定（CSRF 防线入口）", () => {
  const mk = (headers: Record<string, string>): Request =>
    new Request("https://site.example/x", { method: "POST", headers });
  assert.equal(isCrossSiteRequest(mk({ "sec-fetch-site": "cross-site" })), true);
  assert.equal(isCrossSiteRequest(mk({ origin: "https://evil.example" })), true);
  assert.equal(isCrossSiteRequest(mk({ origin: "not-a-url" })), true);
  assert.equal(isCrossSiteRequest(mk({ origin: "https://site.example" })), false);
  assert.equal(isCrossSiteRequest(mk({})), false);
});
