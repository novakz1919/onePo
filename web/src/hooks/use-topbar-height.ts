"use client";

import { useEffect } from "react";

/** 吸附保存条定位基准：实测顶栏高度写入 CSS 变量 --topbar-h（不硬编码猜测），
 *  resize 与顶栏尺寸变化时重测。settings/owner-settings 两页共用（原为复制粘贴）。 */
export function useTopbarHeight(): void {
  useEffect(() => {
    const header = document.querySelector<HTMLElement>("header.topbar");
    const sync = () => {
      document.documentElement.style.setProperty("--topbar-h", `${header?.offsetHeight ?? 0}px`);
    };
    sync();
    window.addEventListener("resize", sync);
    const ro = header && typeof ResizeObserver !== "undefined" ? new ResizeObserver(sync) : null;
    if (header && ro) ro.observe(header);
    return () => {
      window.removeEventListener("resize", sync);
      ro?.disconnect();
      document.documentElement.style.removeProperty("--topbar-h");
    };
  }, []);
}
