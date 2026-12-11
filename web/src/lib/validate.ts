// 输入校验助手：返回首个错误信息字符串，null 表示通过。
// 契约限制：posts.md ≤50000；评论/留言 md ≤10000、name 1-50 非空、website ≤200（http/https）、
// email 必填且格式合法（游客须先验证邮箱所有权，见 lib/visitor-verify.ts）；
// links name ≤100、url ≤500（http/https）、avatar ≤500。

export const POST_MD_MAX = 50000;
export const POST_TITLE_MAX = 80;
export const COMMENT_MD_MAX = 10000;
export const NAME_MAX = 50;
export const WEBSITE_MAX = 200;
export const LINK_NAME_MAX = 100;
export const LINK_URL_MAX = 500;
export const LINK_AVATAR_MAX = 500;
export const SITE_NAME_MAX = 100;
export const SITE_DESC_MAX = 200;
export const OWNER_NAME_MAX = 50;
export const OWNER_TAG_MAX = 20;
export const ABOUT_MD_MAX = 20000;
export const LINKS_FOOT_MAX = 2000;
export const GUESTBOOK_INTRO_MAX = 200;
export const ROBOTS_TXT_MAX = 5000;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const URL_RE = /^https?:\/\//i;

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/** 昵称：非空、≤50 字 */
export function nameError(value: unknown): string | null {
  if (typeof value !== "string") return "昵称不能为空";
  const name = value.trim();
  if (name.length === 0) return "昵称不能为空";
  if (name.length > NAME_MAX) return `昵称不能超过 ${NAME_MAX} 字`;
  return null;
}

/** 邮箱格式校验（单字段用）：空值视为「未填」返回 null；游客侧必填由 parseVisitorFields 负责 */
export function emailError(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string") return "邮箱格式不正确";
  const email = value.trim();
  if (email.length === 0) return null;
  if (!EMAIL_RE.test(email)) return "邮箱格式不正确";
  return null;
}

/** 邮箱归一化：trim + 小写。游客归组键（visitor_key）与邮箱验证 Cookie 的签名口径统一走这里，
    保证「库里比对」「Cookie 比对」「提交比对」三处一致（大小写/首尾空白不产生新身份）。 */
export function normalizeEmail(raw: string): string {
  return raw.trim().toLowerCase();
}

/** 网址：选填；有值则必须 ≤200 且 http(s) 开头 */
export function websiteError(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string") return "网址格式不正确";
  const website = value.trim();
  if (website.length === 0) return null;
  if (website.length > WEBSITE_MAX || !URL_RE.test(website)) return "网址格式不正确";
  return null;
}

/** Markdown 长度（不强制非空；非空性由具体场景决定） */
export function mdLengthError(value: unknown, max: number): string | null {
  if (typeof value !== "string") return "内容格式不正确";
  if (value.length > max) return `内容不能超过 ${max} 字`;
  return null;
}

/** 帖子标题：选填；有值则 ≤80 字且不能换行（trim 后再计长） */
export function postTitleError(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string") return "标题格式不正确";
  if (/[\r\n]/.test(value)) return "标题不能换行";
  const title = value.trim();
  if (title.length === 0) return null;
  if (title.length > POST_TITLE_MAX) return `标题不能超过 ${POST_TITLE_MAX} 字`;
  return null;
}

/** 标题规范化：空白 → null（库里存 NULL 表示无标题） */
export function normalizePostTitle(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const title = value.trim();
  return title.length > 0 ? title : null;
}

export interface VisitorFields {
  name: string;
  /** 邮箱（必填；须先通过验证码验证所有权，见 lib/visitor-verify.ts） */
  email: string;
  website: string | null;
  md: string;
}

/** 评论/留言公共字段解析；返回错误信息字符串或解析结果。
    邮箱必填：SEC-001 整改后，游客身份的唯一可信凭据是「服务端签发且邮箱匹配的验证 Cookie」，
    因此不允许不填邮箱的提交（历史上按浏览器指纹归组的路径已移除）。 */
export function parseVisitorFields(body: unknown): VisitorFields | string {
  if (!isRecord(body)) return "请求体格式错误";
  const name = typeof body.name === "string" ? body.name.trim() : "";
  if (name.length === 0) return "昵称不能为空";
  if (name.length > NAME_MAX) return `昵称不能超过 ${NAME_MAX} 字`;
  const email = typeof body.email === "string" ? body.email.trim() : "";
  if (email.length === 0) return "请填写邮箱（用于验证邮箱所有权）";
  if (!EMAIL_RE.test(email)) return "邮箱格式不正确";
  const websiteRaw = body.website;
  let website: string | null = null;
  if (websiteRaw !== undefined && websiteRaw !== null) {
    if (typeof websiteRaw !== "string") return "网址格式不正确";
    website = websiteRaw.trim();
    if (website.length === 0) {
      website = null;
    } else if (website.length > WEBSITE_MAX || !URL_RE.test(website)) {
      return "网址格式不正确";
    }
  }
  const md = typeof body.md === "string" ? body.md.trim() : "";
  if (md.length === 0) return "内容不能为空";
  if (md.length > COMMENT_MD_MAX) return `内容不能超过 ${COMMENT_MD_MAX} 字`;
  return { name, email, website, md };
}

/** 站长评论 body { md } */
export function parseAdminCommentMd(body: unknown): { md: string } | string {
  if (!isRecord(body)) return "请求体格式错误";
  const md = typeof body.md === "string" ? body.md.trim() : "";
  if (md.length === 0) return "内容不能为空";
  if (md.length > COMMENT_MD_MAX) return `内容不能超过 ${COMMENT_MD_MAX} 字`;
  return { md };
}

export interface LinkInput {
  name: string;
  url: string;
  avatar: string | null;
}

/** 友链 body { name, url, avatar? } */
export function parseLink(body: unknown): LinkInput | string {
  if (!isRecord(body)) return "请求体格式错误";
  const name = typeof body.name === "string" ? body.name.trim() : "";
  if (name.length === 0) return "名称不能为空";
  if (name.length > LINK_NAME_MAX) return `名称不能超过 ${LINK_NAME_MAX} 字`;
  const url = typeof body.url === "string" ? body.url.trim() : "";
  if (url.length === 0 || !URL_RE.test(url)) return "网址格式不正确";
  if (url.length > LINK_URL_MAX) return `网址不能超过 ${LINK_URL_MAX} 字`;
  const avatarRaw = body.avatar;
  let avatar: string | null = null;
  if (avatarRaw !== undefined && avatarRaw !== null) {
    if (typeof avatarRaw !== "string") return "头像地址格式不正确";
    avatar = avatarRaw.trim();
    if (avatar.length === 0) {
      avatar = null;
    } else if (!URL_RE.test(avatar)) {
      return "头像链接需以 http:// 或 https:// 开头";
    } else if (avatar.length > LINK_AVATAR_MAX) {
      return `头像地址不能超过 ${LINK_AVATAR_MAX} 字`;
    }
  }
  return { name, url, avatar };
}

export const SITE_STRING_FIELDS = [
  "siteName",
  "siteDesc",
  "ownerName",
  "ownerTag",
  "aboutMd",
  "linksFoot",
  "guestbookIntro",
  "smtpHost",
  "smtpUser",
  "smtpFrom",
  "smtpPass",
  "notifyEmail",
  "robotsTxt",
] as const;
export const SITE_BOOL_FIELDS = ["linksOn", "guestbookOn", "aboutOn"] as const;
export const SITE_THEME_FIELDS = ["theme"] as const;

const SITE_STRING_MAX: Record<(typeof SITE_STRING_FIELDS)[number], number> = {
  siteName: SITE_NAME_MAX,
  siteDesc: SITE_DESC_MAX,
  ownerName: OWNER_NAME_MAX,
  ownerTag: OWNER_TAG_MAX,
  aboutMd: ABOUT_MD_MAX,
  linksFoot: LINKS_FOOT_MAX,
  guestbookIntro: GUESTBOOK_INTRO_MAX,
  smtpHost: 200,
  smtpUser: 200,
  smtpFrom: 200,
  smtpPass: 500,
  notifyEmail: 200,
  robotsTxt: ROBOTS_TXT_MAX,
};

export type SitePatchInput = Partial<Record<Exclude<(typeof SITE_STRING_FIELDS)[number], "smtpPass">, string>> & {
  /** null = 清除已存密码（落库为空串）；"" 或未传 = 不修改 */
  smtpPass?: string | null;
} & Partial<Record<(typeof SITE_BOOL_FIELDS)[number], boolean>> & {
    theme?: "light" | "dark";
    smtpPort?: number;
  };

/** 站点设置 PATCH 部分字段 */
export function parseSitePatch(body: unknown): SitePatchInput | string {
  if (!isRecord(body)) return "请求体格式错误";
  const patch: SitePatchInput = {};
  for (const field of SITE_STRING_FIELDS) {
    const value = body[field];
    if (value === undefined) continue;
    if (value === null) {
      // 仅 smtpPass 允许显式 null = 清除已存密码（其余字段传 null 属于非法输入）
      if (field !== "smtpPass") return "设置参数不正确";
      patch.smtpPass = null;
      continue;
    }
    if (typeof value !== "string") return "设置参数不正确";
    if (value.length > SITE_STRING_MAX[field]) return "设置参数过长";
    patch[field] = value;
  }
  // 发件地址/收件邮箱格式校验（防邮件头注入）
  for (const field of ["smtpFrom", "notifyEmail"] as const) {
    const value = patch[field];
    if (typeof value === "string" && value !== "" && !EMAIL_RE.test(value)) {
      return "邮箱格式不正确";
    }
  }
  // SMTP 登录名不一定是邮箱（Resend 为 resend、SendGrid 为 apikey），仅禁止换行/控制字符
  if (typeof patch.smtpUser === "string" && /[\r\n\x00-\x1f]/.test(patch.smtpUser)) {
    return "SMTP 账号包含非法字符";
  }
  for (const field of SITE_BOOL_FIELDS) {
    const value = body[field];
    if (value === undefined) continue;
    if (typeof value !== "boolean") return "设置参数不正确";
    patch[field] = value;
  }
  for (const field of SITE_THEME_FIELDS) {
    const value = body[field];
    if (value === undefined) continue;
    if (value !== "light" && value !== "dark") return "设置参数不正确";
    patch[field] = value;
  }
  const port = body.smtpPort;
  if (port !== undefined) {
    if (typeof port !== "number" || !Number.isInteger(port) || (port !== 465 && port !== 587)) {
      return "SMTP 端口仅支持 465 或 587";
    }
    patch.smtpPort = port;
  }
  return patch;
}
