"use client";

import { useEffect, useRef, useState } from "react";

type ToastItem = { id: number; msg: string };
type Listener = (msg: string) => void;

/* 模块级订阅：api.ts 等非组件模块可直接 toast(...) */
const listeners = new Set<Listener>();

export function toast(msg: string): void {
  listeners.forEach((l) => l(msg));
}

export function ToastHost() {
  const [items, setItems] = useState<ToastItem[]>([]);
  const idRef = useRef(0);

  useEffect(() => {
    const on: Listener = (msg) => {
      const id = ++idRef.current;
      setItems((prev) => [...prev, { id, msg }]);
      window.setTimeout(() => {
        setItems((prev) => prev.filter((t) => t.id !== id));
      }, 2500);
    };
    listeners.add(on);
    return () => {
      listeners.delete(on);
    };
  }, []);

  return (
    <div className="toasts" role="status" aria-live="polite">
      {items.map((t) => (
        <div key={t.id} className="toast">
          {t.msg}
        </div>
      ))}
    </div>
  );
}
