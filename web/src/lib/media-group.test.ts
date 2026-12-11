// 媒体分组单测：锁定「连续纯媒体段落合并成一组 / 文字断组 / 空行不断组 / 段内混排不并组」规则。
// fixture 形状照 remark-rehype 的真实输出：块之间会夹一个 "\n" 文本节点，同一行多图之间是空白文本。

import assert from "node:assert/strict";
import { test } from "node:test";

import { groupMediaTree, mediaItemsOf, type HastNodeLike, type MediaItem } from "@/lib/media-group";

function text(value: string): HastNodeLike {
  return { type: "text", value };
}

function img(src: string, alt = ""): HastNodeLike {
  return { type: "element", tagName: "img", properties: { src, alt }, children: [] };
}

function para(...children: HastNodeLike[]): HastNodeLike {
  return { type: "element", tagName: "p", properties: {}, children };
}

function root(...children: HastNodeLike[]): HastNodeLike {
  return { type: "root", children };
}

function kids(node: HastNodeLike): HastNodeLike[] {
  return node.children ?? [];
}

function items(node: HastNodeLike): MediaItem[] {
  return mediaItemsOf(node);
}

test("连续两段纯图：合并成一个媒体组（组内 2 项，顺序不变）", () => {
  const tree = root(para(img("/img/content/a.webp", "图 1")), para(img("/img/content/b.webp", "图 2")));
  groupMediaTree(tree);

  assert.equal(kids(tree).length, 1);
  const group = kids(tree)[0];
  assert.equal(group.type, "element");
  assert.equal(group.tagName, "div");
  assert.deepEqual(group.properties, { className: ["media-group"] });
  assert.deepEqual(items(group), [
    { kind: "image", src: "/img/content/a.webp", alt: "图 1" },
    { kind: "image", src: "/img/content/b.webp", alt: "图 2" },
  ]);
});

test("空行不断组：块之间的 \"\\n\" 空白文本节点既不断组也不渲染", () => {
  const tree = root(para(img("/img/content/a.webp")), text("\n"), para(img("/img/content/b.webp")));
  groupMediaTree(tree);

  assert.equal(kids(tree).length, 1);
  assert.equal(items(kids(tree)[0]).length, 2);
});

test("文字段断组：媒体 → 文字 → 媒体 变成 3 个兄弟节点", () => {
  const tree = root(
    para(img("/img/content/a.webp")),
    text("\n"),
    para(text("中间有文字")),
    text("\n"),
    para(img("/img/content/b.webp")),
  );
  groupMediaTree(tree);

  const out = kids(tree);
  assert.equal(out.length, 3);
  assert.equal(out[0].tagName, "div");
  assert.equal(out[1].tagName, "p");
  assert.equal(out[2].tagName, "div");
  assert.equal(items(out[0]).length, 1);
  assert.equal(items(out[2]).length, 1);
});

test("段内含文字+图片：不并组，段落原样保留", () => {
  const mixed = para(text("说明 "), img("/img/content/a.webp", "图"), text(" 结束"));
  const tree = root(mixed);
  groupMediaTree(tree);

  assert.equal(kids(tree).length, 1);
  assert.equal(kids(tree)[0].tagName, "p");
  assert.deepEqual(kids(kids(tree)[0]), kids(mixed));
});

test("单图不并组到别处：被文字隔开的单图各自成组（各 1 项）", () => {
  const tree = root(
    para(text("前文")),
    text("\n"),
    para(img("/img/content/a.webp")),
    text("\n"),
    para(text("后文")),
    text("\n"),
    para(img("/img/content/b.webp")),
  );
  groupMediaTree(tree);

  const out = kids(tree);
  // 块间空白文本节点被丢掉：只剩「文字段 / 媒体组 / 文字段 / 媒体组」4 个兄弟节点
  assert.equal(out.length, 4);
  assert.equal(out.filter((n) => n.tagName === "div").length, 2);
  assert.deepEqual(
    out.filter((n) => n.tagName === "div").map((n) => items(n).length),
    [1, 1],
  );
});

test("同一行多图（段内空白文本）：合并进同一组", () => {
  const tree = root(para(img("/img/content/a.webp"), text(" "), img("/img/content/b.webp")));
  groupMediaTree(tree);

  assert.equal(kids(tree).length, 1);
  assert.equal(kids(tree)[0].tagName, "div");
  assert.equal(items(kids(tree)[0]).length, 2);
});

test("视频按扩展名判定：.mp4/.webm 进组时 kind=video，其余按图片", () => {
  const tree = root(
    para(img("/img/content/v1.mp4", "视频"), img("/img/content/v2.webm"), img("/img/content/p1.webp")),
  );
  groupMediaTree(tree);

  assert.deepEqual(
    items(kids(tree)[0]).map((it) => it.kind),
    ["video", "video", "image"],
  );
});

test("mediaItemsOf：普通段落（非媒体组）里没有直接媒体子节点时返回空数组", () => {
  assert.deepEqual(mediaItemsOf(undefined), []);
  assert.deepEqual(mediaItemsOf(para(text("只有文字"))), []);
  assert.deepEqual(mediaItemsOf(para(img("/img/content/a.webp"))).length, 1);
});
