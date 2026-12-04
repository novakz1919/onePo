import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import "./globals.css";
import { AdminProvider } from "@/hooks/use-admin";
import { SiteProvider } from "@/hooks/use-site";
import { Topbar } from "@/components/topbar";
import { ToastHost } from "@/components/toast";
import { LightboxHost } from "@/components/lightbox";
import { getSettings } from "@/lib/settings";

/* 全站动态渲染：generateMetadata 依赖 headers()（构造 logo 绝对 URL），
   且各页数据来自 D1；静态预渲染页面会在运行时触发
   "Page changed from static to dynamic, reason: headers" 崩溃。 */
export const dynamic = "force-dynamic";

/* 移动端浏览器界面配色（地址栏等）：取值与 globals.css 的 --bg 一致
   （light #FFFFFF / dark #101010），站点默认主题由 <html data-theme> 决定，
   这里按媒体查询同时声明两套，跟随系统浅/深色。 */
export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#101010" },
  ],
};

/* SEO：复用 lib/settings.getSettings（与公开 API 同一数据源；原型 syncMeta 的服务端版） */
export async function generateMetadata(): Promise<Metadata> {
  const fallback: Metadata = { title: "@", description: "" };
  try {
    const { env } = await getCloudflareContext();
    const settings = await getSettings(env);
    const name = settings.siteName.trim();
    const desc = settings.siteDesc.trim();
    const version = String(settings.logoVersion);
    const host = (await headers()).get("host") ?? "";
    const logoUrl = settings.logoUrl && host ? `https://${host}${settings.logoUrl}` : null;
    const title = name || "博客";
    return {
      // 绝对化 canonical / openGraph 相对路径；极端情况下无 host 时回退 localhost 防止 new URL 抛错
      metadataBase: new URL(`https://${host || "localhost"}`),
      // title.default = 站点名；子页面的 title 走模板 "页面名 · 站点名"
      title: { default: title, template: `%s · ${title}` },
      description: desc,
      robots: { index: true, follow: true },
      icons: settings.logoUrl
        ? { icon: [{ url: `/favicon.ico?v=${encodeURIComponent(version)}`, type: "image/x-icon" }] }
        : undefined,
      openGraph: {
        type: "website",
        title,
        description: desc,
        siteName: title,
        ...(logoUrl ? { images: [{ url: logoUrl }] } : {}),
      },
      twitter: logoUrl
        ? { card: "summary_large_image", title, description: desc, images: [logoUrl] }
        : { card: "summary" },
    };
  } catch {
    return fallback;
  }
}

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  // 首帧主题 = 站点默认主题（设置页选择）；客户端挂载后按「本地记录 > 站点默认」接管
  let theme: "light" | "dark" = "light";
  try {
    const { env } = await getCloudflareContext();
    theme = (await getSettings(env)).theme;
  } catch {
    theme = "light";
  }
  return (
    <html lang="zh-CN" data-theme={theme}>
      <body>
        <AdminProvider>
          <SiteProvider>
            <Topbar />
            <main>{children}</main>
            <ToastHost />
            <LightboxHost />
          </SiteProvider>
        </AdminProvider>
      </body>
    </html>
  );
}
