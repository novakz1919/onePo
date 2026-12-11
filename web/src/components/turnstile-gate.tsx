"use client";

import { useEffect, useState } from "react";
import { Modal } from "@/components/modal";
import { TurnstileWidget } from "@/components/turnstile-widget";

/* 人机验证浮窗：点「发表」时才挂载（脚本按需加载，表单内不常驻渲染）。
   验证成功回调 token 并关闭；关闭（无 token）回调 null。
   何时需要它完全由服务端决定：写接口返回 403 code=turnstile_required 时由调用方打开
   （邮箱所有权验证的发送验证码步骤也复用本弹窗；SEC-001 整改后，有效 email_ok Cookie 期内
   发表评论/留言/回复不再需要人机验证）。发码则**每次**都要真过一遍 Turnstile：没有免验态。 */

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
