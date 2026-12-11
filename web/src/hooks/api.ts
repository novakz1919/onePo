/* API 请求封装：所有 API 调用必须经本文件（统一错误 toast、管理写请求头等）。
   实体类型单一真源在 @/lib/types，此处仅做别名再导出（保持既有 import 路径不变）。 */

import { toast } from "@/components/toast";

import type {
  Comment,
  Link,
  Message,
  ModerationItem,
  Notification,
  Paged,
  Post,
  SiteSettings,
} from "@/lib/types";

/* ============ 实体类型（与后端契约字段一字不差） ============ */

export type { Comment, Link, Message, ModerationItem, Post, SiteSettings };

export type NotificationItem = Notification;

export type LinkItem = Link;

export type PageData<T> = Paged<T>;

export interface PostDetailData {
  post: Post;
  comments: PageData<Comment>;
}

export interface PublicSite {
  siteName: string;
  siteDesc: string;
  ownerName: string;
  /** 站长标识：站长评论/回复在名称后显示这个文字 */
  ownerTag: string;
  linksOn: boolean;
  guestbookOn: boolean;
  aboutOn: boolean;
  guestbookIntro: string;
  logoUrl: string | null;
  /** 站点默认主题（游客未在本地切换时生效） */
  theme: "light" | "dark";
  turnstileSiteKey: string;
  /** 软删清除窗口（毫秒），由服务端 PURGE_AFTER_MS 下发（默认 7 天） */
  purgeAfterMs: number;
}

export interface LinksData {
  links: LinkItem[];
  linksFoot: string;
}

export interface AboutData {
  aboutMd: string;
  totalLikes: number;
  totalPosts: number;
  totalComments: number;
}

/** 分页大小单一真源（lib/constants.ts），此处仅再导出保持既有 import 路径。 */
export { PAGE_SIZE } from "@/lib/constants";

/* ============ 请求核心 ============ */

export class ApiError extends Error {
  status: number;
  /** 服务端业务错误码（如 turnstile_required），无则 null */
  code: string | null;
  constructor(message: string, status: number, code: string | null = null) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }
}

/** 站长登录跳转（原型 loginPill 语义；Access 未登录时调用） */
export function loginRedirect(): void {
  window.location.assign(
    "/api/admin/login?next=" + encodeURIComponent(window.location.pathname + window.location.search)
  );
}

async function request<T>(url: string, init: RequestInit): Promise<T> {
  const isAdminUrl = url.startsWith("/api/admin/");
  let res: Response;
  try {
    // 统一携带 X-Requested-With：同源请求不触发 preflight，跨站表单无法伪造该头（服务端 CSRF 防线）
    const headers = new Headers(init.headers);
    if (!headers.has("x-requested-with")) headers.set("x-requested-with", "fetch");
    // 管理接口不跟随重定向：Access 未登录 302 → 手动引导登录（避免拿到登录页 HTML）
    res = await fetch(url, { ...init, headers, redirect: isAdminUrl ? "manual" : undefined });
  } catch {
    toast("网络错误，请稍后重试");
    throw new ApiError("网络错误，请稍后重试", 0);
  }
  if (isAdminUrl) {
    if (
      res.type === "opaqueredirect" ||
      (res.status >= 300 && res.status < 400) ||
      res.status === 401 ||
      res.status === 403
    ) {
      loginRedirect();
      throw new ApiError("未登录", res.status);
    }
  }
  if (!res.ok) {
    let message = "请求失败";
    let code: string | null = null;
    try {
      const data = (await res.json()) as { error?: string; code?: string };
      if (data && typeof data.error === "string" && data.error) message = data.error;
      if (data && typeof data.code === "string" && data.code) code = data.code;
    } catch {
      /* 保留默认文案 */
    }
    toast(message);
    throw new ApiError(message, res.status, code);
  }
  return (await res.json()) as T;
}

export function apiGet<T>(url: string): Promise<T> {
  return request<T>(url, {});
}

export function apiPost<T>(url: string, body?: unknown): Promise<T> {
  return request<T>(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

export function apiPatch<T>(url: string, body: unknown): Promise<T> {
  return request<T>(url, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

export function apiDelete<T>(url: string): Promise<T> {
  return request<T>(url, { method: "DELETE" });
}

/** multipart 表单（发布帖子/上传图片/上传 Logo；不手动设 Content-Type） */
export function apiForm<T>(url: string, form: FormData): Promise<T> {
  return request<T>(url, { method: "POST", body: form });
}

/** 站长态探测（redirect: manual；不 toast，静默失败） */
export async function apiWhoami(): Promise<boolean> {
  try {
    const res = await fetch("/api/admin/whoami", { redirect: "manual" });
    return res.type !== "opaqueredirect" && res.ok;
  } catch {
    return false;
  }
}
