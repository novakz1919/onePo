import test from "node:test";
import assert from "node:assert/strict";

import { DEFAULT_ROBOTS_TXT, effectiveRobots } from "@/lib/robots";

const SITEMAP = "https://example.com/sitemap.xml";

test("effectiveRobots: 空内容回退内置默认并注入 sitemap", () => {
  assert.equal(DEFAULT_ROBOTS_TXT.includes("{SITEMAP_URL}"), true);
  const out = effectiveRobots("", SITEMAP);
  assert.equal(out, `User-agent: *\nAllow: /\nDisallow: /settings\nDisallow: /notifications\nDisallow: /api/\nSitemap: ${SITEMAP}`);
});

test("effectiveRobots: 自定义内容整体替换；无 Sitemap 行自动追加", () => {
  const out = effectiveRobots("User-agent: BadBot\nDisallow: /", SITEMAP);
  assert.equal(out, "User-agent: BadBot\nDisallow: /\nSitemap: " + SITEMAP + "\n");
});

test("effectiveRobots: 自定义内容自带 Sitemap 行时原样保留（仅补尾换行）", () => {
  const out = effectiveRobots("User-agent: *\nSitemap: https://other.com/sitemap.xml", SITEMAP);
  assert.equal(out, "User-agent: *\nSitemap: https://other.com/sitemap.xml\n");
});

test("effectiveRobots: 纯空白内容视为空（回退默认）", () => {
  assert.equal(effectiveRobots("   \n\t", SITEMAP), effectiveRobots("", SITEMAP));
});
