// 「本条媒体」清单单测：正文引用优先、post_images 行补在后面、媒体语法容忍 title、url → R2 key 反推。

import assert from "node:assert/strict";
import { test } from "node:test";

import {
  isPostOwnedKey,
  mediaCountInMd,
  mediaUrlsInMd,
  mergePostMedia,
  r2KeyOf,
} from "@/lib/media-list";

const IMG_A = "/img/posts/7/a.webp";
const IMG_B = "/img/posts/7/b.webp";
const CONTENT = "/img/content/c.webm";

test("正文引用按出现顺序去重；同一张图两次只算一条", () => {
  const md = `开头\n\n![图](${IMG_A})\n\n文字\n\n![图](${IMG_B})\n\n![图](${IMG_A})`;
  assert.deepEqual(mediaUrlsInMd(md), [IMG_A, IMG_B]);
  assert.equal(mediaCountInMd(md, IMG_A), 2);
  assert.equal(mediaCountInMd(md, IMG_B), 1);
  assert.equal(mediaCountInMd(md, "/img/none.webp"), 0);
});

test("媒体语法带 title 也能识别", () => {
  assert.deepEqual(mediaUrlsInMd(`![图](${IMG_A} "标题")`), [IMG_A]);
});

test("清单：正文中的标 inText，仅在 post_images 里的补在后面标未插入", () => {
  const items = mergePostMedia(`![图](${IMG_A})`, [IMG_A, IMG_B]);
  assert.deepEqual(
    items.map((i) => [i.url, i.inText]),
    [
      [IMG_A, true],
      [IMG_B, false],
    ],
  );
  assert.equal(items[0].kind, "image");
});

test("视频按扩展名判定 kind（编辑弹窗据此显示播放角标）", () => {
  const [item] = mergePostMedia(`![视频](${CONTENT})`);
  assert.equal(item.kind, "video");
});

test("url → R2 key：只认本站 posts/ 与 content/，拒绝路径穿越与外链", () => {
  assert.equal(r2KeyOf(IMG_A), "posts/7/a.webp");
  assert.equal(r2KeyOf(CONTENT), "content/c.webm");
  assert.equal(r2KeyOf(`${CONTENT}#t=0.1`), "content/c.webm");
  assert.equal(r2KeyOf("https://example.com/x.png"), null);
  assert.equal(r2KeyOf("/img/../secret"), null);
  assert.equal(r2KeyOf("/other/a.webp"), null);
});

test("帖内 key 判定：只有 posts/<本帖 id>/ 走 post_images 接口", () => {
  assert.equal(isPostOwnedKey(r2KeyOf(IMG_A), 7), true);
  assert.equal(isPostOwnedKey(r2KeyOf(IMG_A), 8), false);
  assert.equal(isPostOwnedKey(r2KeyOf(CONTENT), 7), false);
  assert.equal(isPostOwnedKey(null, 7), false);
});
