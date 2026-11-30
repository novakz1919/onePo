"use client";

import type { MouseEvent } from "react";
import { PAGE_SIZE } from "@/hooks/api";

interface PaginationProps {
  total: number;
  page: number;
  onPage: (page: number) => void;
  /** URL 查询参数名（评论 cpage / 留言板 gp / 首页默认 p） */
  param?: string;
}

/* 数字分页（10/页 + 共 N 条，样式与结构照原型 paginationHTML）。
   使用 <a href> 保留新标签页打开能力，点击时仍走前端 onPage。 */
export function Pagination({ total, page, onPage, param = "p" }: PaginationProps) {
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  if (pages <= 1) return null;
  const nums: number[] = [];
  for (let i = 1; i <= pages; i++) nums.push(i);
  const hrefOf = (n: number) => `?${param}=${n}`;
  const go = (n: number) => (e: MouseEvent<HTMLAnchorElement>) => {
    e.preventDefault();
    onPage(n);
  };
  return (
    <nav className="pagination" aria-label="分页">
      <a
        className="pg-nav"
        href={page > 1 ? hrefOf(page - 1) : undefined}
        aria-label="上一页"
        aria-disabled={page === 1}
        onClick={(e) => {
          e.preventDefault();
          if (page > 1) onPage(page - 1);
        }}
      >
        ‹
      </a>
      {nums.map((i) => (
        <a
          key={i}
          className={`pg ${i === page ? "cur" : ""}`}
          href={hrefOf(i)}
          aria-current={i === page ? "page" : undefined}
          onClick={go(i)}
        >
          {i}
        </a>
      ))}
      <a
        className="pg-nav"
        href={page < pages ? hrefOf(page + 1) : undefined}
        aria-label="下一页"
        aria-disabled={page === pages}
        onClick={(e) => {
          e.preventDefault();
          if (page < pages) onPage(page + 1);
        }}
      >
        ›
      </a>
      <span className="aux">共 {total} 条</span>
    </nav>
  );
}
