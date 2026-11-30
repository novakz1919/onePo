"use client";

import { useCallback, useEffect, useState } from "react";
import { useSite } from "@/hooks/use-site";

export type Theme = "light" | "dark";

/* 主题机制：html[data-theme] 属性。
   优先级：URL ?theme=dark（预览/调试）> 游客本地 localStorage > 站点默认主题（设置页选择）。
   SSR 首帧由服务端按站点默认主题渲染（layout data-theme），
   客户端挂载后：本地有记录则切到记录值；否则切到站点默认值（与 SSR 一致则无闪烁）。 */

function applyTheme(t: Theme): void {
  document.documentElement.dataset.theme = t;
}

function readLocalTheme(): Theme | null {
  try {
    const v = localStorage.getItem("theme");
    return v === "dark" || v === "light" ? v : null;
  } catch {
    return null;
  }
}

export function useTheme() {
  const { site } = useSite();
  const [theme, setThemeState] = useState<Theme>("light");

  // URL ?theme= 显式指定 > 游客本地记录 > 站点默认主题（site 异步到位后应用）
  useEffect(() => {
    const q = new URLSearchParams(window.location.search).get("theme");
    if (q === "dark" || q === "light") {
      applyTheme(q);
      setThemeState(q);
      return;
    }
    const local = readLocalTheme();
    if (local) {
      applyTheme(local);
      setThemeState(local);
      return;
    }
    if (site) {
      applyTheme(site.theme);
      setThemeState(site.theme);
    }
  }, [site]);

  useEffect(() => {
    const onChanged = (e: Event) => setThemeState((e as CustomEvent<Theme>).detail);
    window.addEventListener("theme-changed", onChanged);
    return () => window.removeEventListener("theme-changed", onChanged);
  }, []);

  const setTheme = useCallback((t: Theme) => {
    applyTheme(t);
    try {
      localStorage.setItem("theme", t);
    } catch {
      /* ignore */
    }
    setThemeState(t);
    window.dispatchEvent(new CustomEvent<Theme>("theme-changed", { detail: t }));
  }, []);

  const toggle = useCallback(() => {
    setTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark");
  }, [setTheme]);

  return { theme, setTheme, toggle };
}
