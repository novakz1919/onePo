// settings 表读写（key/value 全量存一张表）与 SiteSettings 组装。
// logoUrl：R2 存在 site/logo 则返回 /static/logo?v=<logo_version>，否则 null。

import { executeOn, queryAllOn, queryOneOn } from "@/lib/db";
import { toBool } from "@/lib/json";
import type { SiteSettings } from "@/lib/types";
import type { SitePatchInput } from "@/lib/validate";

interface SettingsRow {
  key: string;
  value: string;
}

const SETTINGS_KEYS: Record<string, string> = {
  siteName: "site_name",
  siteDesc: "site_desc",
  ownerName: "owner_name",
  ownerTag: "owner_tag",
  linksOn: "links_on",
  guestbookOn: "guestbook_on",
  aboutOn: "about_on",
  aboutMd: "about_md",
  linksFoot: "links_foot",
  guestbookIntro: "guestbook_intro",
  theme: "theme",
  smtpHost: "smtp_host",
  smtpPort: "smtp_port",
  smtpUser: "smtp_user",
  smtpFrom: "smtp_from",
  smtpPass: "smtp_pass",
  notifyEmail: "notify_email",
  robotsTxt: "robots_txt",
};

export async function readSettingsMap(db: D1Database): Promise<Map<string, string>> {
  const rows = await queryAllOn<SettingsRow>(db, "SELECT key, value FROM settings", []);
  return new Map(rows.map((row) => [row.key, row.value]));
}

/**
 * SMTP 是否配置完整（host/user/pass 均非空）。
 * 用途：① 邮件发送前置判定（mailer.loadSmtpConfig）；
 *       ② 游客邮箱所有权验证的可用性——未配置时公开写接口降级为「Turnstile + 强制待审核」
 *          （见 app/api/public/posts/[id]/comments/route.ts 与 messages/route.ts）。
 * 放在 settings.ts 而非 mailer.ts：mailer 依赖 settings，反向依赖会成环。
 */
export function smtpConfigured(map: Map<string, string>): boolean {
  const host = (map.get("smtp_host") ?? "").trim();
  const user = (map.get("smtp_user") ?? "").trim();
  const pass = map.get("smtp_pass") ?? "";
  return host.length > 0 && user.length > 0 && pass.length > 0;
}

export async function getSettings(env: CloudflareEnv): Promise<SiteSettings> {
  const map = await readSettingsMap(env.DB);
  const rawVersion = Number(map.get("logo_version") ?? "0");
  const logoVersion = Number.isFinite(rawVersion) ? rawVersion : 0;
  const theme = map.get("theme") === "dark" ? "dark" : "light";
  const rawPort = Number(map.get("smtp_port") ?? "");
  const smtpPort = Number.isInteger(rawPort) && rawPort > 0 && rawPort < 65536 ? rawPort : 465;
  const logoHead = await env.R2.head("site/logo");
  return {
    siteName: map.get("site_name") ?? "",
    siteDesc: map.get("site_desc") ?? "",
    ownerName: map.get("owner_name") ?? "",
    ownerTag: map.get("owner_tag") || "站长",
    linksOn: toBool(map.get("links_on")),
    guestbookOn: toBool(map.get("guestbook_on")),
    aboutOn: toBool(map.get("about_on")),
    aboutMd: map.get("about_md") ?? "",
    linksFoot: map.get("links_foot") ?? "",
    guestbookIntro: map.get("guestbook_intro") ?? "",
    logoUrl: logoHead ? `/static/logo?v=${logoVersion}` : null,
    logoVersion,
    theme,
    smtpHost: map.get("smtp_host") ?? "",
    smtpPort,
    smtpUser: map.get("smtp_user") ?? "",
    smtpFrom: map.get("smtp_from") ?? "",
    // 密码不回显：任何 GET 都只返回空串；PATCH 传空串表示不修改
    smtpPass: "",
    notifyEmail: map.get("notify_email") ?? "",
    robotsTxt: map.get("robots_txt") ?? "",
  };
}

/** 部分字段更新（布尔存 "1"/"0"），返回全量设置 */
export async function applySitePatch(env: CloudflareEnv, patch: SitePatchInput): Promise<SiteSettings> {
  for (const [field, value] of Object.entries(patch)) {
    const key = SETTINGS_KEYS[field];
    if (!key) continue;
    // 密码留空 = 不修改（管理 GET 不回显，避免保存时清空已存密码）；显式 null = 清除（写空串）
    if (field === "smtpPass" && value === "") continue;
    let stored: string;
    if (typeof value === "boolean") stored = value ? "1" : "0";
    else if (value === null) stored = "";
    else stored = String(value);
    await executeOn(
      env.DB,
      "INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
      [key, stored],
    );
  }
  return getSettings(env);
}

/** logo_version + 1（破缓存），返回新版本号 */
export async function bumpLogoVersion(env: CloudflareEnv): Promise<number> {
  const row = await queryOneOn<{ value: string }>(env.DB, "SELECT value FROM settings WHERE key = 'logo_version'", []);
  const current = Number(row?.value ?? "0");
  const next = (Number.isFinite(current) ? current : 0) + 1;
  await executeOn(env.DB, "UPDATE settings SET value = ? WHERE key = 'logo_version'", [String(next)]);
  return next;
}

/** 软删清除窗口（毫秒）：读 PURGE_AFTER_MS，默认 7 天（与 custom-worker.ts 同语义） */
export function purgeWindowMs(env: CloudflareEnv): number {
  const v = Number(env.PURGE_AFTER_MS);
  return Number.isFinite(v) && v > 0 ? v : 7 * 24 * 60 * 60 * 1000;
}
