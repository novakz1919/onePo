// robots.txt：自定义内容整体替换；空内容回退到内置默认（现行规则：放行全站、
// 屏蔽站长专属页与接口、声明 sitemap）。默认常量同时用于「恢复默认」按钮。

/** 内置默认 robots.txt（与自定义内容落库前的现行规则一致） */
export const DEFAULT_ROBOTS_TXT = [
  "User-agent: *",
  "Allow: /",
  "Disallow: /settings",
  "Disallow: /notifications",
  "Disallow: /api/",
  "Sitemap: {SITEMAP_URL}",
].join("\n");

/** 自定义内容生效：非空即整体替换（Sitemap 行按请求 host 注入）；空 = 用默认 */
export function effectiveRobots(custom: string, sitemapUrl: string): string {
  const content = custom.trim();
  if (!content) return DEFAULT_ROBOTS_TXT.replace("{SITEMAP_URL}", sitemapUrl);
  if (!/[Ss]itemap:/i.test(content)) {
    return `${content}\nSitemap: ${sitemapUrl}\n`;
  }
  return content.endsWith("\n") ? content : `${content}\n`;
}
