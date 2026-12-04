"use client";

import { useEffect, useState } from "react";
import { fmtAbs, fmtTime } from "@/components/format";

/* SSR 首帧渲染绝对日期（与客户端首帧一致，避免水合错误），
   mount 后切换为相对时间并每分钟刷新（逻辑照原型 fmtTime）。 */
export function TimeAgo({ ts }: { ts: string }) {
  const [now, setNow] = useState(0);

  useEffect(() => {
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  return <time dateTime={ts}>{now > 0 ? fmtTime(ts, now) : fmtAbs(ts)}</time>;
}
