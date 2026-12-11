// images.ts 单测：MIME ↔ 扩展名、媒体类型判定、图片/视频魔数、大小上限、multipart 提取校验。
// 只测纯逻辑与 File 提取（collectMedia/collectImages 不触网、不依赖 Miniflare）。

import assert from "node:assert/strict";
import { test } from "node:test";

import {
  MAX_IMAGE_BYTES,
  MAX_VIDEO_BYTES,
  collectImages,
  collectMedia,
  extForMime,
  magicOk,
  mediaKind,
} from "@/lib/images";
import type { CollectedMedia } from "@/lib/images";

function head(...values: number[]): Uint8Array<ArrayBuffer> {
  return new Uint8Array(values);
}

const PNG_HEAD = head(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d);
const MP4_HEAD = head(0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d);
const MOV_HEAD = head(0x00, 0x00, 0x00, 0x14, 0x66, 0x74, 0x79, 0x70, 0x71, 0x74, 0x20, 0x20);
const WEBM_HEAD = head(0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81);

function fileOf(bytes: Uint8Array<ArrayBuffer>, name: string, type: string): File {
  return new File([bytes], name, { type });
}

function mediaList(result: CollectedMedia[] | string): CollectedMedia[] {
  assert.ok(Array.isArray(result), `不应返回错误文案：${String(result)}`);
  return result;
}

function fileList(result: File[] | string): File[] {
  assert.ok(Array.isArray(result), `不应返回错误文案：${String(result)}`);
  return result;
}

test("extForMime: 图片四种格式映射", () => {
  assert.equal(extForMime("image/png"), "png");
  assert.equal(extForMime("image/jpeg"), "jpg");
  assert.equal(extForMime("image/webp"), "webp");
  assert.equal(extForMime("image/gif"), "gif");
});

test("extForMime: 视频三种格式映射（mp4/webm/mov）", () => {
  assert.equal(extForMime("video/mp4"), "mp4");
  assert.equal(extForMime("video/webm"), "webm");
  assert.equal(extForMime("video/quicktime"), "mov");
});

test("extForMime: 白名单外（svg/avi/空串）返回 undefined", () => {
  assert.equal(extForMime("image/svg+xml"), undefined);
  assert.equal(extForMime("video/x-msvideo"), undefined);
  assert.equal(extForMime(""), undefined);
});

test("mediaKind: 图片 MIME → image，视频 MIME → video", () => {
  for (const type of ["image/png", "image/jpeg", "image/webp", "image/gif"]) {
    assert.equal(mediaKind(type), "image");
  }
  for (const type of ["video/mp4", "video/webm", "video/quicktime"]) {
    assert.equal(mediaKind(type), "video");
  }
});

test("mediaKind: 白名单外返回 undefined", () => {
  assert.equal(mediaKind("image/svg+xml"), undefined);
  assert.equal(mediaKind("application/octet-stream"), undefined);
  assert.equal(mediaKind(""), undefined);
});

test("magicOk: 图片四种格式魔数通过", () => {
  assert.equal(magicOk("image/png", PNG_HEAD), true);
  assert.equal(magicOk("image/jpeg", head(0xff, 0xd8, 0xff, 0xe0)), true);
  assert.equal(magicOk("image/webp", head(0x52, 0x49, 0x46, 0x46, 0x00, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50)), true);
  assert.equal(magicOk("image/gif", head(0x47, 0x49, 0x46, 0x38, 0x37, 0x61)), true);
  assert.equal(magicOk("image/gif", head(0x47, 0x49, 0x46, 0x38, 0x39, 0x61)), true);
});

test("magicOk: 图片魔数错误或过短拒绝", () => {
  assert.equal(magicOk("image/png", head(0x89, 0x50, 0x4e, 0x46, 0x0d, 0x0a, 0x1a, 0x0a)), false);
  assert.equal(magicOk("image/jpeg", head(0xff, 0xd8, 0x00)), false);
  assert.equal(magicOk("image/webp", head(0x52, 0x49, 0x46, 0x46, 0x00, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x41)), false);
  assert.equal(magicOk("image/gif", head(0x47, 0x49, 0x46, 0x38, 0x36, 0x61)), false);
  assert.equal(magicOk("image/png", head(0x89, 0x50)), false);
});

test("magicOk: mp4/mov 要求 offset 4 起为 ftyp（ISO BMFF）", () => {
  assert.equal(magicOk("video/mp4", MP4_HEAD), true);
  assert.equal(magicOk("video/quicktime", MOV_HEAD), true);
  // ftyp 落在 offset 0 不是合法 ISO BMFF
  assert.equal(magicOk("video/mp4", head(0x66, 0x74, 0x79, 0x70, 0x00, 0x00, 0x00, 0x00)), false);
  // 不足 8 字节
  assert.equal(magicOk("video/mp4", head(0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79)), false);
  // offset 4 起不是 ftyp（moov 等其它 box）
  assert.equal(magicOk("video/mp4", head(0x00, 0x00, 0x00, 0x18, 0x6d, 0x6f, 0x6f, 0x76)), false);
});

test("magicOk: webm 要求 EBML 头 1A 45 DF A3", () => {
  assert.equal(magicOk("video/webm", WEBM_HEAD), true);
  // 第 3 字节写成 D4 属于非标准头（需求草稿中的笔误），拒绝
  assert.equal(magicOk("video/webm", head(0x1a, 0x45, 0xd4, 0xa3, 0x00, 0x00, 0x00, 0x00)), false);
  assert.equal(magicOk("video/webm", head(0x1a, 0x45, 0xdf)), false);
});

test("magicOk: 媒体类型与内容交叉不通过", () => {
  assert.equal(magicOk("video/mp4", PNG_HEAD), false);
  assert.equal(magicOk("image/png", MP4_HEAD), false);
  assert.equal(magicOk("image/png", WEBM_HEAD), false);
  assert.equal(magicOk("application/octet-stream", PNG_HEAD), false);
});

test("大小上限：图片 10MB、视频 50MB", () => {
  assert.equal(MAX_IMAGE_BYTES, 10 * 1024 * 1024);
  assert.equal(MAX_VIDEO_BYTES, 50 * 1024 * 1024);
});

test("collectMedia: 单张 png 通过并给出 kind/ext", async () => {
  const form = new FormData();
  form.append("images", fileOf(PNG_HEAD, "a.png", "image/png"));
  const media = mediaList(await collectMedia(form));
  assert.equal(media.length, 1);
  assert.equal(media[0].kind, "image");
  assert.equal(media[0].ext, "png");
  assert.equal(media[0].file.name, "a.png");
});

test("collectMedia: mp4 视频通过并给出 kind/ext", async () => {
  const form = new FormData();
  form.append("images", fileOf(MP4_HEAD, "a.mp4", "video/mp4"));
  const media = mediaList(await collectMedia(form));
  assert.equal(media[0].kind, "video");
  assert.equal(media[0].ext, "mp4");
});

test("collectMedia: 白名单外 MIME（视频 avi）拒绝", async () => {
  const form = new FormData();
  form.append("images", fileOf(MP4_HEAD, "a.avi", "video/x-msvideo"));
  assert.equal(await collectMedia(form), "文件格式不支持");
});

test("collectMedia: 无文件或非文件条目拒绝", async () => {
  assert.equal(await collectMedia(new FormData()), "至少需要 1 个文件");
  const form = new FormData();
  form.append("images", "not-a-file");
  assert.equal(await collectMedia(form), "文件格式不支持");
});

test("collectMedia: 视频魔数不匹配回视频错误文案", async () => {
  const form = new FormData();
  form.append("images", fileOf(PNG_HEAD, "fake.mp4", "video/mp4"));
  assert.equal(await collectMedia(form), "视频需为 mp4/webm/mov，且不超过 50MB");
});

test("collectMedia: 图片魔数不匹配回图片错误文案", async () => {
  const form = new FormData();
  form.append("images", fileOf(MP4_HEAD, "fake.png", "image/png"));
  assert.equal(await collectMedia(form), "图片格式不支持");
});

test("collectImages: 帖子配图仍只收图片，视频 MIME 拒绝", async () => {
  const form = new FormData();
  form.append("images", fileOf(MP4_HEAD, "a.mp4", "video/mp4"));
  assert.equal(await collectImages(form, { min: 0 }), "图片格式不支持");
});

test("collectImages: 不再限制张数（12 张全部通过）", async () => {
  const form = new FormData();
  for (let i = 0; i < 12; i += 1) {
    form.append("images", fileOf(PNG_HEAD, `a${i}.png`, "image/png"));
  }
  const files = fileList(await collectImages(form, { min: 0 }));
  assert.equal(files.length, 12);
});

test("collectImages: min 1 时空表单报至少需要 1 张图片", async () => {
  assert.equal(await collectImages(new FormData(), { min: 1 }), "至少需要 1 张图片");
});
