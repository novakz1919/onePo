import type { CSSProperties } from "react";

export interface AvatarProps {
  name: string;
  avatarUrl?: string | null;
  size: number;
  /** solid = 站长风格实心圆（深底浅字）；默认 letter = 灰底首字 */
  variant?: "letter" | "solid";
  className?: string;
}

/* 头像：有 avatarUrl（本站 /avatar/<不透明 id> 反代，或站点 logo）用图片；否则回退首字圆。
   SEC-003 整改后页面不再直连 gravatar.com，avatarUrl 恒为本站地址。 */
export function Avatar({ name, avatarUrl, size, variant = "letter", className }: AvatarProps) {
  const cls = `gravatar ${className ?? ""}`.trim();
  if (avatarUrl) {
    return <img className={cls} style={{ width: size, height: size }} src={avatarUrl} alt="" loading="lazy" />;
  }
  const initial = (name || "匿").trim().charAt(0) || "匿";
  const style: CSSProperties =
    variant === "solid"
      ? {
          width: size,
          height: size,
          background: "var(--fg)",
          color: "var(--bg)",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          fontSize: Math.round(size * 0.4),
          fontWeight: 700,
          flex: "none",
        }
      : {
          width: size,
          height: size,
          background: "var(--bg2)",
          color: "var(--muted)",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          fontSize: Math.round(size * 0.42),
          fontWeight: 600,
          flex: "none",
        };
  return (
    <div className={cls} style={style}>
      {initial}
    </div>
  );
}
