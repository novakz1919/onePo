"use client";

import { useLayoutEffect, useRef, useState } from "react";

import { excerptOf, plainTextOf, sentenceUnits } from "@/lib/excerpt";

/* 时间线摘要：服务端先给一个保守的完整句摘要（窄屏约 3 行），
   客户端再按真实容器宽度精修——只在完整句处收尾，绝不出现半句。
   单句本身超过 3 行时退到「分句」边界补「…」（唯一会出现省略号的情况）。 */

const LINES = 3;
/* 分句边界：中英文的逗号/顿号/分号/冒号 */
const CLAUSE_RE = /[^，、；：,;:]+[，、；：,;:]*|\n+/g;

function fitExcerpt(el: HTMLElement, full: string): string {
  if (!full) return "";
  const lineHeight = parseFloat(getComputedStyle(el).lineHeight);
  const maxHeight = (Number.isFinite(lineHeight) ? lineHeight : 24) * LINES + 1;
  const fits = (text: string): boolean => {
    el.textContent = text;
    return el.scrollHeight <= maxHeight;
  };

  const units = sentenceUnits(full);
  if (fits(full)) return full;
  for (let n = units.length - 1; n >= 1; n -= 1) {
    const text = units.slice(0, n).join("").trimEnd();
    if (fits(text)) return text;
  }

  const first = (units[0] ?? full).trimEnd();
  const clauses = first.match(CLAUSE_RE) ?? [first];
  for (let m = clauses.length; m >= 2; m -= 1) {
    const text = `${clauses.slice(0, m).join("").trimEnd().replace(/[，、；：,;:]+$/, "")}…`;
    if (fits(text)) return text;
  }
  fits(first);
  return first;
}

export function PostExcerpt({ md }: { md: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [text, setText] = useState(() => excerptOf(md));
  const textRef = useRef(text);
  textRef.current = text;

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const full = plainTextOf(md);
    let lastWidth = -1;
    const run = (): void => {
      const width = el.clientWidth;
      if (width === 0 || width === lastWidth) return;
      lastWidth = width;
      const next = fitExcerpt(el, full);
      if (next !== textRef.current) {
        textRef.current = next;
        setText(next);
      }
    };
    run();
    const observer = new ResizeObserver(run);
    observer.observe(el);
    return () => observer.disconnect();
  }, [md]);

  if (!text) return null;
  return (
    <div className="post-excerpt" ref={ref}>
      {text}
    </div>
  );
}
