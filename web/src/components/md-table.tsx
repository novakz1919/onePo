"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

/** Markdown 表格（GFM）容器：外层负责横向滚动，窄屏/列多时整表横滑而不把中文挤成竖排。
 *  只有真的溢出才显示「可左右滑动查看完整表格」提示（实测 scrollWidth，视口变化由 ResizeObserver 兜住）。
 *  表格本身由 react-markdown 生成，斑马纹样式在 globals.css 的 .md-table-* 里。 */
export function MdTable({ children }: { children?: ReactNode }) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [scrollable, setScrollable] = useState(false);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const update = () => setScrollable(el.scrollWidth > el.clientWidth + 1);
    update();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(update);
    observer?.observe(el);
    return () => observer?.disconnect();
  }, []);

  return (
    <div className={scrollable ? "md-table-wrap is-scrollable" : "md-table-wrap"}>
      <div className="md-table-scroll" ref={scrollRef}>
        <table>{children}</table>
      </div>
      <div className="md-table-hint">可左右滑动查看完整表格</div>
    </div>
  );
}
