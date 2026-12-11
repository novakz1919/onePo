"use client";

import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";

/* Turnstile（managed 模式）：站点 key 从 /api/public/site 的 turnstileSiteKey 取；
   全站只加载一次脚本（模块级 promise 缓存）；key 为空不渲染、token 传空串。 */

export interface TurnstileHandle {
  reset: () => void;
}

interface TurnstileApi {
  render(
    el: HTMLElement,
    opts: {
      sitekey: string;
      callback?: (token: string) => void;
      "expired-callback"?: () => void;
      "error-callback"?: () => void;
    }
  ): string;
  reset(id?: string): void;
  remove(id: string): void;
}

declare global {
  interface Window {
    turnstile?: TurnstileApi;
    __tsReady?: () => void;
  }
}

let turnstilePromise: Promise<void> | null = null;

function loadTurnstile(): Promise<void> {
  if (window.turnstile) return Promise.resolve();
  if (turnstilePromise) return turnstilePromise;
  turnstilePromise = new Promise<void>((resolve) => {
    const prev = window.__tsReady;
    window.__tsReady = () => {
      if (prev) prev();
      resolve();
    };
    const script = document.createElement("script");
    script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit&onload=__tsReady";
    script.async = true;
    script.onerror = () => resolve();
    document.head.appendChild(script);
  });
  return turnstilePromise;
}

interface TurnstileWidgetProps {
  siteKey: string;
  onToken: (token: string | null) => void;
}

export const TurnstileWidget = forwardRef<TurnstileHandle, TurnstileWidgetProps>(function TurnstileWidget(
  { siteKey, onToken },
  ref
) {
  const containerRef = useRef<HTMLDivElement>(null);
  const idRef = useRef<string | null>(null);
  const onTokenRef = useRef(onToken);

  useEffect(() => {
    onTokenRef.current = onToken;
  });

  useEffect(() => {
    if (!siteKey) return;
    let cancelled = false;
    let id: string | null = null;
    loadTurnstile().then(() => {
      if (cancelled || !containerRef.current || !window.turnstile) return;
      id = window.turnstile.render(containerRef.current, {
        sitekey: siteKey,
        callback: (token: string) => onTokenRef.current(token),
        "expired-callback": () => onTokenRef.current(null),
        "error-callback": () => onTokenRef.current(null),
      });
      idRef.current = id;
    });
    return () => {
      cancelled = true;
      if (id && window.turnstile) {
        try {
          window.turnstile.remove(id);
        } catch {
          /* ignore */
        }
      }
    };
  }, [siteKey]);

  useImperativeHandle(
    ref,
    () => ({
      reset: () => {
        if (idRef.current && window.turnstile) {
          try {
            window.turnstile.reset(idRef.current);
          } catch {
            /* ignore */
          }
        }
      },
    }),
    []
  );

  if (!siteKey) return null;
  return <div ref={containerRef} />;
});
