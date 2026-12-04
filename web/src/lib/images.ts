// 内容图片/视频：multipart 提取校验 + 直写 R2 并建 post_images 关联。
// MIME 白名单 image/png|jpeg|webp|gif + video/mp4|webm|quicktime + 文件魔数校验；
// 图片单张 ≤10MB、视频单文件 ≤50MB；帖子配图不限张数。

import { executeOn, queryAllOn, queryOneOn } from "@/lib/db";

export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
export const MAX_VIDEO_BYTES = 50 * 1024 * 1024;

const MIME_EXT: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif",
  "video/mp4": "mp4",
  "video/webm": "webm",
  "video/quicktime": "mov",
};

const VIDEO_TYPES = new Set(["video/mp4", "video/webm", "video/quicktime"]);

export type MediaKind = "image" | "video";

/** 声明 MIME → 扩展名（图片与视频；非白名单返回 undefined） */
export function extForMime(type: string): string | undefined {
  return Object.hasOwn(MIME_EXT, type) ? MIME_EXT[type] : undefined;
}

/** 声明 MIME → 媒体类型（非白名单返回 undefined） */
export function mediaKind(type: string): MediaKind | undefined {
  if (!Object.hasOwn(MIME_EXT, type)) return undefined;
  return VIDEO_TYPES.has(type) ? "video" : "image";
}

export interface StoredImage {
  key: string;
  url: string;
}

/** 读文件头 12 字节用于魔数校验（失败返回 null → 拒绝） */
async function fileHead(file: File): Promise<Uint8Array | null> {
  try {
    return new Uint8Array(await file.slice(0, 12).arrayBuffer());
  } catch {
    return null;
  }
}

/** 按声明 MIME 校验文件魔数（防伪装扩展名；content-type 仍以声明 MIME 为准） */
export function magicOk(type: string, head: Uint8Array): boolean {
  switch (type) {
    case "image/png":
      return (
        head.length >= 8 &&
        head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e && head[3] === 0x47 &&
        head[4] === 0x0d && head[5] === 0x0a && head[6] === 0x1a && head[7] === 0x0a
      );
    case "image/jpeg":
      return head.length >= 3 && head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff;
    case "image/webp":
      return (
        head.length >= 12 &&
        head[0] === 0x52 && head[1] === 0x49 && head[2] === 0x46 && head[3] === 0x46 &&
        head[8] === 0x57 && head[9] === 0x45 && head[10] === 0x42 && head[11] === 0x50
      );
    case "image/gif":
      return (
        head.length >= 6 &&
        head[0] === 0x47 && head[1] === 0x49 && head[2] === 0x46 && head[3] === 0x38 &&
        (head[4] === 0x37 || head[4] === 0x39) && head[5] === 0x61
      );
    case "video/mp4":
    case "video/quicktime":
      // ISO BMFF：offset 4 起 4 字节固定为 'ftyp'（mp4 与 mov 同容器，不细究 brand）
      return (
        head.length >= 8 &&
        head[4] === 0x66 && head[5] === 0x74 && head[6] === 0x79 && head[7] === 0x70
      );
    case "video/webm":
      // EBML 头魔数 1A 45 DF A3（注意第 3、4 字节为 DF A3）
      return (
        head.length >= 4 &&
        head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3
      );
    default:
      return false;
  }
}

/** 从 multipart 取出 images 文件并校验（仅图片：MIME 白名单 + 魔数 + 大小）；返回错误信息字符串或文件数组 */
export async function collectImages(formData: FormData, opts: { min: number }): Promise<File[] | string> {
  const entries = formData.getAll("images");
  if (entries.some((entry) => !(entry instanceof File))) {
    return "图片格式不支持";
  }
  const files = entries as File[];
  if (files.length < opts.min) {
    return opts.min === 1 ? "至少需要 1 张图片" : "图片格式不支持";
  }
  for (const file of files) {
    if (file.size === 0 || mediaKind(file.type) !== "image") {
      return "图片格式不支持";
    }
    if (file.size > MAX_IMAGE_BYTES) {
      return "单张图片不能超过 10MB";
    }
    const head = await fileHead(file);
    if (!head || !magicOk(file.type, head)) {
      return "图片格式不支持";
    }
  }
  return files;
}

export interface CollectedMedia {
  file: File;
  kind: MediaKind;
  ext: string;
}

const VIDEO_ERROR = "视频需为 mp4/webm/mov，且不超过 50MB";

/** 从 multipart 取出 images 文件并校验（图片或视频：MIME 白名单 + 魔数 + 大小）；返回错误信息字符串或文件数组 */
export async function collectMedia(formData: FormData): Promise<CollectedMedia[] | string> {
  const entries = formData.getAll("images");
  if (entries.some((entry) => !(entry instanceof File))) {
    return "文件格式不支持";
  }
  const files = entries as File[];
  if (files.length === 0) {
    return "至少需要 1 个文件";
  }
  const collected: CollectedMedia[] = [];
  for (const file of files) {
    if (file.size === 0) return "文件格式不支持";
    const kind = mediaKind(file.type);
    const ext = extForMime(file.type);
    if (!kind || !ext) return "文件格式不支持";
    if (kind === "video") {
      if (file.size > MAX_VIDEO_BYTES) return VIDEO_ERROR;
      const head = await fileHead(file);
      if (!head || !magicOk(file.type, head)) return VIDEO_ERROR;
    } else {
      if (file.size > MAX_IMAGE_BYTES) return "单张图片不能超过 10MB";
      const head = await fileHead(file);
      if (!head || !magicOk(file.type, head)) return "图片格式不支持";
    }
    collected.push({ file, kind, ext });
  }
  return collected;
}

/** 写 R2（key = posts/<postId>/<uuid>.<ext>）并追加 post_images 行（position 从 startPosition 递增）。
 *  单张失败补偿：R2 已写但行未落库时回删对象，不留孤儿。 */
export async function storePostImages(
  env: CloudflareEnv,
  postId: number,
  files: File[],
  startPosition: number,
): Promise<StoredImage[]> {
  const stored: StoredImage[] = [];
  let position = startPosition;
  for (const file of files) {
    const ext = extForMime(file.type);
    if (!ext) {
      throw new Error("unsupported image type");
    }
    const key = `posts/${postId}/${crypto.randomUUID()}.${ext}`;
    const bytes = new Uint8Array(await file.arrayBuffer());
    let putOk = false;
    try {
      await env.R2.put(key, bytes, { httpMetadata: { contentType: file.type } });
      putOk = true;
      await executeOn(env.DB, "INSERT INTO post_images (post_id, key, position) VALUES (?, ?, ?)", [postId, key, position]);
    } catch (err) {
      if (putOk) {
        try {
          await env.R2.delete(key);
        } catch {
          /* 补偿尽力而为 */
        }
      }
      throw err;
    }
    stored.push({ key, url: `/img/${key}` });
    position += 1;
  }
  return stored;
}

/** 删除某帖全部图片：R2 对象 + post_images 行（发布失败补偿 / 整帖清理用） */
export async function removePostImages(env: CloudflareEnv, postId: number): Promise<void> {
  const rows = await queryAllOn<{ key: string }>(env.DB, "SELECT key FROM post_images WHERE post_id = ?", [postId]);
  for (const row of rows) {
    try {
      await env.R2.delete(row.key);
    } catch {
      /* 补偿尽力而为 */
    }
  }
  await executeOn(env.DB, "DELETE FROM post_images WHERE post_id = ?", [postId]);
}

/** 当前最大 position + 1（追加用） */
export async function nextImagePosition(db: D1Database, postId: number): Promise<number> {
  const row = await queryOneOn<{ p: number }>(
    db,
    "SELECT COALESCE(MAX(position), 0) + 1 AS p FROM post_images WHERE post_id = ?",
    [postId],
  );
  return row?.p ?? 1;
}
