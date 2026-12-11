// 站点邮件：SMTP 配置从 settings 表读取，模板贴合站点样式（白底黑字、圆角卡片、黑按钮——
// 与 globals.css 浅色主题 token 一致）。
// 所有发送走 ctx.waitUntil / 调用方 try-catch：邮件失败绝不影响主流程。

import { readSettingsMap, smtpConfigured } from "@/lib/settings";
import { sendMail, type SmtpConfig } from "@/lib/smtp";

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** 取 SMTP 配置；缺 host/user/pass 任一返回 null（视为未配置，跳过发送）
 *  from = 发件地址 smtp_from（为空回退 smtpUser）——Resend/SES 等账号与发件地址不同时分开配置 */
export async function loadSmtpConfig(env: CloudflareEnv): Promise<(SmtpConfig & { from: string }) | null> {
  const map = await readSettingsMap(env.DB);
  if (!smtpConfigured(map)) return null;
  const host = (map.get("smtp_host") ?? "").trim();
  const user = (map.get("smtp_user") ?? "").trim();
  const pass = map.get("smtp_pass") ?? "";
  const rawPort = Number(map.get("smtp_port") ?? "");
  const port = Number.isInteger(rawPort) && rawPort > 0 && rawPort < 65536 ? rawPort : 465;
  const from = (map.get("smtp_from") ?? "").trim() || user;
  return { host, port, user, pass, from };
}

function siteShell(siteName: string, title: string, bodyHtml: string, siteUrl: string): string {
  const name = escapeHtml(siteName || "博客");
  const host = escapeHtml(siteUrl);
  return `<!DOCTYPE html><html><head><meta charset="utf-8"></head>
<body style="margin:0;padding:0;background:#F7F7F7;font-family:-apple-system,'PingFang SC','Microsoft YaHei',sans-serif;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F7F7F7;padding:24px 12px;">
<tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;">
<tr><td style="background:#FFFFFF;border:1px solid rgba(0,0,0,.09);border-radius:12px;padding:28px 24px;">
<div style="font-size:13px;color:#737373;margin-bottom:6px;">${name}</div>
<div style="font-size:18px;font-weight:700;color:#171717;margin-bottom:16px;">${escapeHtml(title)}</div>
${bodyHtml}
</td></tr>
<tr><td align="center" style="padding:16px 0 0;font-size:12px;color:#737373;">
来自 <a href="https://${host}" style="color:#737373;">${name}</a> 的通知
</td></tr>
</table>
</td></tr>
</table>
</body></html>`;
}

function button(label: string, url: string): string {
  return `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:18px 0 4px;"><tr><td style="background:#171717;border-radius:999px;">
<a href="${escapeHtml(url)}" style="display:inline-block;color:#FFFFFF;font-size:14px;font-weight:600;text-decoration:none;padding:9px 22px;">${escapeHtml(label)}</a>
</td></tr></table>`;
}

const IGNORE_NOTE = `<div style="margin-top:14px;font-size:12px;color:#737373;">如这封邮件与您无关，请忽略。</div>`;

export interface SiteMailContext {
  siteName: string;
  /** 站点绝对地址（协议+host，如 https://example.com），用于邮件内链接 */
  siteUrl: string;
}

/** 站长通知：新评论/回复/留言（pending=true 待审核 / false 白名单自动通过） */
export function adminNewItemMail(
  ctx: SiteMailContext,
  kind: "评论" | "回复" | "留言",
  actorName: string,
  snippet: string,
  link: string,
  pending: boolean,
): { subject: string; html: string } {
  const subject = `【${ctx.siteName || "博客"}】新的${kind}`;
  const html = siteShell(
    ctx.siteName,
    `新的${kind}`,
    `<div style="font-size:14px;color:#171717;line-height:1.7;">
<b>${escapeHtml(actorName)}</b> 提交了${kind}：<br>
<div style="background:#F7F7F7;border-radius:8px;padding:10px 12px;margin-top:8px;font-size:13px;color:#171717;">${escapeHtml(snippet)}${snippet.length >= 120 ? "…" : ""}</div>
${kind === "留言" ? "" : `<div style="margin-top:10px;font-size:13px;color:#737373;">${pending ? "去管理页点击「未审核」即可展示。" : "已自动审核通过并公开展示。"}</div>`}
</div>${button("查看", link)}`,
    ctx.siteUrl,
  );
  return { subject, html };
}

/** 游客通知：审核通过 */
export function visitorApprovedMail(
  ctx: SiteMailContext,
  kind: "留言" | "评论",
  link: string,
): { subject: string; html: string } {
  const subject = `【${ctx.siteName || "博客"}】你的${kind}已通过审核`;
  const html = siteShell(
    ctx.siteName,
    `${kind}已通过审核`,
    `<div style="font-size:14px;color:#171717;line-height:1.7;">
你在「${escapeHtml(ctx.siteName || "博客")}」提交的${kind}已通过审核并公开展示。
</div>${button("查看", link)}${IGNORE_NOTE}`,
    ctx.siteUrl,
  );
  return { subject, html };
}

/** 游客通知：站长回复了你的留言/评论 */
export function visitorReplyMail(
  ctx: SiteMailContext,
  kind: "留言" | "评论",
  ownerName: string,
  replyMd: string,
  link: string,
): { subject: string; html: string } {
  const subject = `【${ctx.siteName || "博客"}】${ownerName}回复了你的${kind}`;
  const html = siteShell(
    ctx.siteName,
    `${ownerName}回复了你`,
    `<div style="font-size:14px;color:#171717;line-height:1.7;">
<b>${escapeHtml(ownerName)}</b> 回复了你的${kind}：<br>
<div style="background:#F7F7F7;border-radius:8px;padding:10px 12px;margin-top:8px;font-size:13px;color:#171717;">${escapeHtml(replyMd)}</div>
</div>${button("查看", link)}${IGNORE_NOTE}`,
    ctx.siteUrl,
  );
  return { subject, html };
}

/** 游客邮箱所有权验证码（发表评论/留言前验证邮箱归属；10 分钟内有效） */
export function visitorCodeMail(ctx: SiteMailContext, code: string): { subject: string; html: string } {
  const subject = `【${ctx.siteName || "博客"}】邮箱验证码`;
  const html = siteShell(
    ctx.siteName,
    "邮箱验证码",
    `<div style="font-size:14px;color:#171717;line-height:1.7;">
在「${escapeHtml(ctx.siteName || "博客")}」发表评论/留言前需验证邮箱所有权，验证码：
<div style="margin:12px 0;padding:10px 12px;background:#F7F7F7;border-radius:8px;font-size:22px;font-weight:700;letter-spacing:4px;color:#171717;">${escapeHtml(code)}</div>
验证码 10 分钟内有效。验证通过后 7 天内再次发表无需重复验证。
</div>${IGNORE_NOTE}`,
    ctx.siteUrl,
  );
  return { subject, html };
}

/** 发送站点邮件（尽力而为：未配置或失败都静默返回 false） */
export async function sendSiteMail(
  env: CloudflareEnv,
  to: string,
  mail: { subject: string; html: string },
  fromName: string,
): Promise<boolean> {
  try {
    const cfg = await loadSmtpConfig(env);
    if (!cfg) return false;
    await sendMail(cfg, cfg.from, fromName, to, mail.subject, mail.html);
    return true;
  } catch (err) {
    console.error("site mail send failed:", err);
    return false;
  }
}
