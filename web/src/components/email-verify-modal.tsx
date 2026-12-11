"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Modal } from "@/components/modal";
import { TurnstileWidget } from "@/components/turnstile-widget";
import { apiPost, ApiError } from "@/hooks/api";

/* 邮箱所有权验证浮窗（SEC-001 整改）：
   1) 先完成 Turnstile（发送验证码前必须过人机验证，且**每次发码都要真验**，无免验 Cookie）；
   2) 人机验证通过即请求发送 6 位验证码（服务端走后台配置的 SMTP 发信）；
   3) 输入验证码校验 → 服务端下发 HttpOnly email_ok Cookie（值由服务端 HMAC 签名）；
   4) 回调 onVerified() 让上层用同一条内容重新提交——此时免人机验证、免验证码。
   失败重试：Turnstile token 一次性，失败后重置 widget 重新验证。 */

interface EmailVerifyModalProps {
  /** 待验证邮箱（提交表单里填的那个） */
  email: string;
  /** Turnstile site key（空 = 未配置，此时退化为手动「发送验证码」按钮，服务端会拒/降级） */
  siteKey: string;
  /** 验证成功（Cookie 已下发）→ 上层重新提交 */
  onVerified: () => void;
  onClose: () => void;
}

export function EmailVerifyModal({ email, siteKey, onVerified, onClose }: EmailVerifyModalProps) {
  const [step, setStep] = useState<"human" | "code">("human");
  /** Turnstile widget 重挂载计数（失败重试时 +1 拿新 token） */
  const [attempt, setAttempt] = useState(0);
  const [sending, setSending] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [code, setCode] = useState("");
  const [cooldown, setCooldown] = useState(0);
  const [err, setErr] = useState("");
  const sentRef = useRef(false);

  // 重发冷却倒计时
  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(timer);
  }, [cooldown]);

  const send = useCallback(
    async (token: string) => {
      setSending(true);
      setErr("");
      try {
        const r = await apiPost<{ resendAfterSec: number }>("/api/public/email/send-code", { email, token });
        setStep("code");
        setCooldown(r.resendAfterSec || 60);
      } catch (e) {
        // 失败可重试：token 一次性，重置人机验证
        sentRef.current = false;
        setAttempt((a) => a + 1);
        setErr(e instanceof ApiError ? e.message : "验证码发送失败，请稍后再试");
      } finally {
        setSending(false);
      }
    },
    [email]
  );

  const onToken = useCallback(
    (token: string | null) => {
      if (!token || sentRef.current) return;
      sentRef.current = true;
      void send(token);
    },
    [send]
  );

  const resend = useCallback(() => {
    if (cooldown > 0 || sending) return;
    setErr("");
    setCode("");
    setStep("human");
    sentRef.current = false;
    setAttempt((a) => a + 1);
  }, [cooldown, sending]);

  const verify = useCallback(async () => {
    const value = code.trim();
    if (!/^\d{6}$/.test(value)) {
      setErr("请输入 6 位数字验证码");
      return;
    }
    setVerifying(true);
    setErr("");
    try {
      await apiPost("/api/public/email/verify", { email, code: value });
      onVerified();
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : "验证失败，请稍后再试");
      setCode("");
    } finally {
      setVerifying(false);
    }
  }, [code, email, onVerified]);

  return (
    <Modal title="验证邮箱" onClose={onClose} busy={sending || verifying}>
      <p className="aux" style={{ lineHeight: 1.6, marginBottom: 12 }}>
        {step === "human"
          ? `发表前需验证邮箱所有权：完成下方人机验证后，我们会向 ${email} 发送 6 位验证码。`
          : `验证码已发送至 ${email}，10 分钟内有效。`}
      </p>
      {step === "human" ? (
        <>
          {siteKey ? (
            <div style={{ display: "flex", justifyContent: "center", minHeight: 70 }}>
              <TurnstileWidget key={attempt} siteKey={siteKey} onToken={onToken} />
            </div>
          ) : (
            <div className="modal-foot">
              <button className="btn-primary" onClick={() => void send("")} disabled={sending}>
                发送验证码
              </button>
            </div>
          )}
          {sending && (
            <p className="aux" style={{ textAlign: "center" }}>
              正在发送验证码…
            </p>
          )}
        </>
      ) : (
        <>
          <div className="field">
            <input
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
              placeholder="6 位验证码"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              style={{ letterSpacing: 6, textAlign: "center" }}
            />
          </div>
          <div className="modal-foot">
            <button className="btn-ghost" onClick={resend} disabled={cooldown > 0 || sending}>
              {cooldown > 0 ? `${cooldown}s 后可重发` : "重新发送"}
            </button>
            <button className="btn-primary" onClick={() => void verify()} disabled={verifying || code.length !== 6}>
              验证并发表
            </button>
          </div>
        </>
      )}
      {err && <div className="field-err">{err}</div>}
    </Modal>
  );
}
