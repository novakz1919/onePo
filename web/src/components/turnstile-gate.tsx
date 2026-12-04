"use client";

import { useEffect, useState } from "react";
import { Modal } from "@/components/modal";
import { TurnstileWidget } from "@/components/turnstile-widget";

/* 人机验证浮窗：点「发表」时才挂载（脚本按需加载，表单内不常驻渲染）。
   验证成功回调 token 并关闭；关闭（无 token）回调 null。
   免重验标记：本地 ts.ok（毫秒时间戳，24h 内有效）仅用于跳过弹窗预判；
   服务端仍以 HttpOnly ts_ok Cookie 为准（伪造本地标记只会被服务端 403 拦下再弹窗）。 */

const TS_OK_KEY = "ts.ok";
const TS_OK_TTL = 24 * 60 * 60 * 1000;

export function tsOkRecently(): boolean {
  try {
    const v = Number(localStorage.getItem(TS_OK_KEY));
    return Number.isFinite(v) && Date.now() - v < TS_OK_TTL;
  } catch {
    return false;
  }
}

export function markTsOk(): void {
  try {
    localStorage.setItem(TS_OK_KEY, String(Date.now()));
  } catch {
    /* ignore */
  }
}

export function TurnstileModal({
  siteKey,
  onDone,
}: {
  siteKey: string;
  /** token 验证成功回调（关闭弹窗后调用方继续提交） */
  onDone: (token: string | null) => void;
}) {
  const [token, setToken] = useState<string | null>(null);

  useEffect(() => {
    if (token) {
      onDone(token);
    }
  }, [token, onDone]);

  return (
    <Modal title="人机验证" onClose={() => onDone(null)}>
      <p className="aux" style={{ lineHeight: 1.6, marginBottom: 12 }}>
        请完成下方验证后继续发表
      </p>
      <div style={{ display: "flex", justifyContent: "center", minHeight: 70 }}>
        <TurnstileWidget siteKey={siteKey} onToken={setToken} />
      </div>
    </Modal>
  );
}
