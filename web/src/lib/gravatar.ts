// Gravatar 头像：邮箱只存 md5(trim(lower(email)))，头像 URL 由服务端生成。

import { md5Hex } from "@/lib/md5";

export function emailToHash(email: string): string {
  return md5Hex(email.trim().toLowerCase());
}

export function avatarUrl(emailHash: string): string {
  return `https://www.gravatar.com/avatar/${emailHash}?d=identicon&s=96`;
}
