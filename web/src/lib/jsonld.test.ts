// JSON-LD 序列化单测（SEC-004）：`<`/`>`/`&` 必须转义为 JSON 合法的 \u00XX，
// 语义不变（JSON.parse 可还原），且不可能提前闭合 <script>。

import assert from "node:assert/strict";
import { test } from "node:test";

import { jsonLdScript } from "@/lib/jsonld";

test("jsonLdScript: 标题里的 </script> 被转义，不再闭合脚本标签", () => {
  const ld = { "@type": "BlogPosting", headline: '</script><img src=x onerror="alert(1)">' };
  const out = jsonLdScript(ld);
  assert.equal(out.includes("</script"), false);
  assert.equal(out.includes("<"), false, "任何 < 都必须转义");
  assert.ok(out.includes("\\u003c"));
  // 仍是合法 JSON，且语义不变（搜索引擎/浏览器解析 JSON-LD 得到原值）
  assert.deepEqual(JSON.parse(out), ld);
});

test("jsonLdScript: & 与 > 也转义（HTML 实体/标签语境双保险）", () => {
  const out = jsonLdScript({ text: "a & b > c" });
  assert.equal(out.includes("&"), false);
  assert.equal(out.includes(">"), false);
  assert.deepEqual(JSON.parse(out), { text: "a & b > c" });
});

test("jsonLdScript: 普通对象保持原样结构与字段", () => {
  const ld = { "@context": "https://schema.org", "@type": "BlogPosting", headline: "周末进山", datePublished: "2026-01-02" };
  assert.deepEqual(JSON.parse(jsonLdScript(ld)), ld);
  assert.equal(JSON.parse(jsonLdScript(null)), null);
});
