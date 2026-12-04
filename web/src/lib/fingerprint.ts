// 浏览器指纹（仅客户端）：未留邮箱游客的评论管理归组键。
// FingerprintJS（Apache-2.0 / MIT）纯浏览器信号哈希，不上传任何原始指纹成分；
// 结果仅作为 visitor_key 落库用于区分不同未留邮箱游客。sessionStorage 缓存避免重复计算。

const CACHE_KEY = "onepo_fp_v1";

let cached: string | null = null;

/** 获取本浏览器指纹（visitorId）；失败回空串（服务端按空 visitor_key 处理，不影响发表） */
export async function getVisitorFingerprint(): Promise<string> {
  if (cached) return cached;
  try {
    const stored = sessionStorage.getItem(CACHE_KEY);
    if (stored) {
      cached = stored;
      return stored;
    }
    const mod = await import("@fingerprintjs/fingerprintjs");
    const fp = await mod.load();
    const result = await fp.get();
    const id = result.visitorId;
    if (id) {
      sessionStorage.setItem(CACHE_KEY, id);
      cached = id;
    }
    return id ?? "";
  } catch {
    return "";
  }
}
