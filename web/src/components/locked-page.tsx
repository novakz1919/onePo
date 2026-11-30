import Link from "next/link";
import { IconLock } from "@/components/icons";

/* 游客打开站长专属页的锁定页（文案照原型） */
export function LockedPage({ title, text }: { title: string; text: string }) {
  return (
    <div className="center-state">
      <div className="state-icon">
        <IconLock />
      </div>
      <h2>{title}</h2>
      <p>{text}</p>
      <Link className="btn-primary" href="/">
        返回首页
      </Link>
    </div>
  );
}
