// 游客头像与 Gravatar 收口（SEC-003 整改后）：
//  - 公开接口/页面只出现不透明 `avatar_id`（随机 16 字节 hex，每行独立，不含邮箱信息）；
//  - 邮箱 md5（Gravatar 的输入）只存在于服务端：/avatar/<avatar_id> 由 Worker 反查后回源，
//    访客的 IP 也不再直连 gravatar.com。
//
// 历史 email_hash 列仍保留（白名单/归组用其哈希口径），但不再下发。

import { DEFAULT_AVATAR_PATH } from "@/lib/default-avatar";
import { md5Hex } from "@/lib/md5";

/** Gravatar 口径的邮箱哈希：md5(trim(lower(email)))（历史 email_hash 列同口径） */
export function emailToHash(email: string): string {
  return md5Hex(email.trim().toLowerCase());
}

/** 新的不透明头像 id：16 字节随机 hex（32 字符）；与邮箱、行号都无关联 */
export function newAvatarId(): string {
  const buf = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(buf, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** avatar_id 形状校验（路由入口先过这一关，避免把任意字符串带进 SQL/R2 key） */
export function isAvatarId(value: string): boolean {
  return /^[0-9a-f]{32}$/.test(value);
}

/** 下发给前端的头像 URL：有 id 走本站反代，无 id（异常/历史未回填）回退默认 SVG */
export function avatarPath(avatarId: string | null | undefined): string {
  return avatarId && isAvatarId(avatarId) ? `/avatar/${avatarId}` : DEFAULT_AVATAR_PATH;
}

/** /avatar/<id> 的反代上游地址（Gravatar identicon，96px） */
export function gravatarUpstreamUrl(emailHash: string, size = 96): string {
  return `https://www.gravatar.com/avatar/${emailHash}?d=identicon&s=${size}`;
}
