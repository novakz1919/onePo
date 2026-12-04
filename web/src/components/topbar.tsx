"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { IconBell, IconGear, IconMenu, IconMoon, IconSun } from "@/components/icons";
import { useAdmin } from "@/hooks/use-admin";
import { useSite } from "@/hooks/use-site";
import { useTheme } from "@/hooks/use-theme";
import { loginRedirect, type PublicSite } from "@/hooks/api";

/* 导航项：停用的页面不在导航展示（站长与游客一致）；设置仅站长（桌面齿轮 + 移动菜单） */
function navItems(admin: boolean, site: PublicSite | null): Array<[string, string, string]> {
  const items: Array<[string, string, string]> = [["home", "首页", "/"]];
  if (site?.linksOn ?? false) items.push(["links", "友链", "/links"]);
  if (site?.guestbookOn ?? false) items.push(["guestbook", "留言板", "/guestbook"]);
  if (site?.aboutOn ?? false) items.push(["about", "关于", "/about"]);
  if (admin) items.push(["settings", "设置", "/settings"]);
  return items;
}

export function Topbar() {
  const { admin } = useAdmin();
  const { site, unread } = useSite();
  const { theme, toggle } = useTheme();
  const pathname = usePathname();
  const router = useRouter();
  const [menuOpen, setMenuOpen] = useState(false);

  // 路由变化时收起移动端菜单
  useEffect(() => {
    setMenuOpen(false);
  }, [pathname]);

  // 键盘 D 切换主题（照原型，输入框内忽略）
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = (target?.tagName ?? "").toLowerCase();
      if (tag === "input" || tag === "textarea" || target?.isContentEditable) return;
      if (e.key === "d" || e.key === "D") toggle();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [toggle]);

  const isAdmin = admin === true;
  const items = navItems(isAdmin, site);
  const owner = (site?.ownerName || "站长").trim();
  const siteName = (site?.siteName ?? "").trim();
  const mark = siteName ? siteName[0] : "@";

  return (
    <header className="topbar">
      <div className="topbar-inner">
        <Link href="/" className="logo">
          {site?.logoUrl ? (
            <div className="logo-img">
              <img src={site.logoUrl} alt="" />
            </div>
          ) : (
            <div className="logo-mark">{mark}</div>
          )}
          {siteName && <div className="logo-name">{siteName}</div>}
        </Link>
        <nav className="topnav">
          {items
            .filter(([k]) => k !== "settings")
            .map(([k, label, href]) => (
              <Link key={k} href={href} className={pathname === href ? "active" : undefined}>
                {label}
              </Link>
            ))}
        </nav>
        <div className="mobile-nav">
          <Link href="/" className={`m-home ${pathname === "/" ? "active" : ""}`}>
            首页
          </Link>
          <button
            className="icon-btn"
            title="导航"
            aria-label="导航菜单"
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen(!menuOpen)}
          >
            <IconMenu />
          </button>
        </div>
        <div className="topbar-actions">
          <button className="icon-btn" title="切换主题" aria-label="切换主题" onClick={toggle}>
            {theme === "light" ? <IconMoon /> : <IconSun />}
          </button>
          {isAdmin && (
            <button className="icon-btn" title="通知" aria-label="通知" onClick={() => router.push("/notifications")}>
              <IconBell />
              {unread > 0 && <span className="badge">{unread}</span>}
            </button>
          )}
          {isAdmin && (
            <button
              className="icon-btn"
              id="gearBtn"
              title="站点设置"
              aria-label="站点设置"
              onClick={() => router.push("/settings")}
            >
              <IconGear />
            </button>
          )}
          {isAdmin ? (
            <Link href="/settings/owner" className="login-pill">
              {owner}
            </Link>
          ) : (
            <button className="login-pill" onClick={loginRedirect}>
              登录
            </button>
          )}
        </div>
      </div>
      <div className={`mnav ${menuOpen ? "open" : ""}`}>
        {items
          .filter(([k]) => k !== "home")
          .map(([k, label, href]) => (
            <Link key={k} href={href} className={pathname === href ? "active" : undefined}>
              {label}
            </Link>
          ))}
      </div>
    </header>
  );
}
