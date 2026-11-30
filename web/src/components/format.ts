/* 计数与时间格式（逻辑照原型 fmt / fmtTime） */

const MINUTE = 60e3;
const HOUR = 3600e3;
const DAY = 86400e3;

/** ≥1000 显示为 x.xk（原型 fmt） */
export function fmt(n: number): string {
  return n >= 1000 ? (n / 1000).toFixed(1).replace(/\.0$/, "") + "k" : String(n);
}

/** <7 天相对时间，≥7 天 "YYYY年MM月DD日"（now 用于服务端/客户端确定性渲染） */
export function fmtTime(ts: string | number, now: number): string {
  const t = typeof ts === "string" ? new Date(ts).getTime() : ts;
  const d = now - t;
  if (d < MINUTE) return "刚刚";
  if (d < HOUR) return Math.floor(d / MINUTE) + " 分钟前";
  if (d < DAY) return Math.floor(d / HOUR) + " 小时前";
  if (d < 7 * DAY) return Math.floor(d / DAY) + " 天前";
  // mount 后按本地时区显示绝对日期
  return fmtAbsLocal(t);
}

/** 绝对日期 "YYYY年MM月DD日"，按 UTC 计算（SSR 首帧占位用：服务器与客户端首帧结果一致，避免水合不一致） */
export function fmtAbs(ts: string | number): string {
  const t = typeof ts === "string" ? new Date(ts).getTime() : ts;
  const d = new Date(t);
  return d.getUTCFullYear() + "年" + (d.getUTCMonth() + 1) + "月" + d.getUTCDate() + "日";
}

/** 绝对日期（本地时区，仅客户端 mount 后使用） */
function fmtAbsLocal(ts: string | number): string {
  const t = typeof ts === "string" ? new Date(ts).getTime() : ts;
  const d = new Date(t);
  return d.getFullYear() + "年" + (d.getMonth() + 1) + "月" + d.getDate() + "日";
}
