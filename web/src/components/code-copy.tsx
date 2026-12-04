"use client";

import { useRef, useState } from "react";

import { toast } from "@/components/toast";

/** 兼容老浏览器/非安全上下文的复制（navigator.clipboard 不可用时） */
function legacyCopy(text: string): boolean {
  const ta = document.createElement("textarea");
  ta.value = text;
  ta.setAttribute("readonly", "");
  ta.style.position = "fixed";
  ta.style.opacity = "0";
  document.body.appendChild(ta);
  ta.select();
  let ok = false;
  try {
    ok = document.execCommand("copy");
  } catch {
    ok = false;
  }
  document.body.removeChild(ta);
  return ok;
}

/** 代码块右上角的复制按钮：复制成功后自己变「已复制」并 toast */
export function CodeCopy({ code }: { code: string }) {
  const [done, setDone] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  async function copy() {
    let ok = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(code);
        ok = true;
      }
    } catch {
      ok = false;
    }
    if (!ok) ok = legacyCopy(code);
    if (!ok) {
      toast("复制失败，请手动选择");
      return;
    }
    setDone(true);
    toast("代码已复制");
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setDone(false), 1600);
  }

  return (
    <button type="button" className="code-copy" onClick={() => void copy()}>
      {done ? "已复制" : "复制"}
    </button>
  );
}
