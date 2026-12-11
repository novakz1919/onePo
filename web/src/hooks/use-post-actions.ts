"use client";

import { useCallback, useState } from "react";

import { toast } from "@/components/toast";
import { apiDelete, apiPatch, apiPost } from "@/hooks/api";

/**
 * 帖子的站长操作（置顶/软删/恢复/立即彻底删除）：post-card 与 post-detail 共用。
 * remove/restore/purge 返回是否成功（调用方据此决定是否关闭确认框/重取数据）；
 * busy 覆盖删除、恢复与立即删除进行中（防双击 + 按钮禁用）。
 */
export function usePostActions(postId: number, onChanged: () => void) {
  const [busy, setBusy] = useState(false);

  const pin = useCallback(
    async (pinned: boolean) => {
      try {
        await apiPatch(`/api/admin/posts/${postId}`, { pinned: !pinned });
        toast(pinned ? "已取消置顶" : "已置顶");
        onChanged();
      } catch {
        /* 错误 toast 已由 api 层处理 */
      }
    },
    [postId, onChanged],
  );

  const remove = useCallback(
    async (): Promise<boolean> => {
      setBusy(true);
      try {
        await apiDelete(`/api/admin/posts/${postId}`);
        toast("动态已删除（7 天后彻底清除）");
        onChanged();
        return true;
      } catch {
        /* 错误 toast 已由 api 层处理 */
        return false;
      } finally {
        setBusy(false);
      }
    },
    [postId, onChanged],
  );

  const restore = useCallback(
    async (): Promise<boolean> => {
      if (busy) return false;
      setBusy(true);
      try {
        await apiPost(`/api/admin/posts/${postId}/restore`);
        toast("已恢复");
        onChanged();
        return true;
      } catch {
        /* 错误 toast 已由 api 层处理 */
        return false;
      } finally {
        setBusy(false);
      }
    },
    [busy, postId, onChanged],
  );

  const purge = useCallback(
    async (): Promise<boolean> => {
      if (busy) return false;
      setBusy(true);
      try {
        await apiDelete(`/api/admin/posts/${postId}/purge`);
        toast("已彻底删除");
        onChanged();
        return true;
      } catch {
        /* 错误 toast 已由 api 层处理 */
        return false;
      } finally {
        setBusy(false);
      }
    },
    [busy, postId, onChanged],
  );

  return { busy, pin, remove, restore, purge };
}
