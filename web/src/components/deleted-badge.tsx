"use client";

import { useEffect, useState } from "react";
import { ConfirmDialog } from "@/components/modal";
import { useSite } from "@/hooks/use-site";

/* 软删除徽标 + 「立即删除」「恢复」按钮（文案照原型 delBadgeHTML；仅站长可见）。
   「立即删除」= 跳过 7 天清除窗口当场硬删（R2 媒体、级联回复与关联数据一并清），不可恢复；
   清除窗口由 /api/public/site 的 purgeAfterMs 下发（默认 7 天）。 */
export function DeletedBadge({
  deletedAt,
  onRestore,
  onPurge,
}: {
  deletedAt: string;
  onRestore: () => void;
  /** 立即彻底删除；返回是否成功（成功时宿主行会被移除/重载，本组件随之卸载） */
  onPurge: () => Promise<boolean>;
}) {
  const { site } = useSite();
  const [days, setDays] = useState<number | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [purging, setPurging] = useState(false);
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

  async function handlePurge() {
    if (purging) return;
    setPurging(true);
    try {
      if (await onPurge()) setConfirmOpen(false);
    } finally {
      setPurging(false);
    }
  }

  return (
    <div className="del-row">
      <span className="del-badge">{days === null ? "已删除" : `已删除 · 将于 ${days} 天后清除`}</span>
      <button className="btn-ghost btn-del-now" onClick={() => setConfirmOpen(true)}>
        立即删除
      </button>
      <button className="btn-ghost" onClick={onRestore}>
        恢复
      </button>
      <ConfirmDialog
        open={confirmOpen}
        title="立即删除"
        text="将跳过 7 天保留期，立即彻底清除且不可恢复；相关图片/视频与回复会一并删除。"
        onConfirm={() => void handlePurge()}
        onClose={() => setConfirmOpen(false)}
        busy={purging}
      />
    </div>
  );
}
