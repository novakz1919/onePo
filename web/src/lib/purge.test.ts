import assert from "node:assert/strict";
import test from "node:test";

import { mediaKeysInMd } from "@/lib/purge";

test("提取正文里引用的本站媒体 key：去重、去掉 ?v=/#t= 片段、忽略外链", () => {
  const md = [
    "![a](/img/posts/12/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee.webp)",
    "![b](/img/content/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee.png?v=2#x)",
    "![a 再来一次](/img/posts/12/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee.webp)",
    "![外链](https://example.com/x.png)",
    "![站内静态](/static/logo)",
  ].join("\n");
  assert.deepEqual(mediaKeysInMd(md), [
    "posts/12/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee.webp",
    "content/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee.png",
  ]);
});

test("拒绝路径穿越的引用", () => {
  assert.deepEqual(mediaKeysInMd("![x](/img/posts/1/../../etc/passwd)"), []);
});
