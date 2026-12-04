"use client";

import { useEffect, useState } from "react";
import { useSite } from "@/hooks/use-site";

/* 软删除徽标 + 恢复按钮（文案照原型 delBadgeHTML；仅站长可见）。
   清除窗口由 /api/public/site 的 purgeAfterMs 下发（默认 7 天）。 */
export function DeletedBadge({ deletedAt, onRestore }: { deletedAt: string; onRestore: () => void }) {
  const { site } = useSite();
  const [days, setDays] = useState<number | null>(null);
  const windowMs = site?.purgeAfterMs ?? 7 * 86400e3;

  useEffect(() => {
    const compute = () => {
      const del = new Date(deletedAt).getTime();
      setDays(Math.max(1, Math.ceil((del + windowMs - Date.now()) / 86400e3)));
    };
    compute();
    const timer = window.setInterval(compute, 3600e3);
    return () => window.clearInterval(timer);
  }, [deletedAt, windowMs]);

  return (
    <div className="del-row">
      <span className="del-badge">{days === null ? "已删除" : `已删除 · 将于 ${days} 天后清除`}</span>
      <button className="btn-ghost" onClick={onRestore}>
        恢复
      </button>
    </div>
  );
}
