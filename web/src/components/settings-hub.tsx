"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { IconComment, IconGear, IconRobot, IconUser } from "@/components/icons";
import { LockedPage } from "@/components/locked-page";
import { useAdmin } from "@/hooks/use-admin";

/* 设置中枢：功能子页导航（站点设置 / 站长信息 / 评论管理 / 爬虫规则） */
const SUBPAGES: Array<{ href: string; label: string; desc: string; icon: ReactNode }> = [
  {
    href: "/settings/site",
    label: "站点设置",
    desc: "Logo、站名、页面开关、主题与邮箱通知",
    icon: <IconGear />,
  },
  {
    href: "/settings/owner",
    label: "站长信息",
    desc: "站长用户名与标识、登录信息",
    icon: <IconUser />,
  },
  {
    href: "/settings/comments",
    label: "评论管理",
    desc: "统一审核所有评论、留言与回复",
    icon: <IconComment />,
  },
  {
    href: "/settings/robots",
    label: "爬虫规则",
    desc: "自定义 robots.txt 内容",
    icon: <IconRobot />,
  },
];

export function SettingsHub() {
  const { admin } = useAdmin();
  if (admin === false) {
    return <LockedPage title="登录后使用站点设置" text="站点设置仅站长可用" />;
  }
  return (
    <>
      <div className="page-head">
        <h1 className="page-title">设置</h1>
      </div>
      <div className="set-hub">
        {SUBPAGES.map((sp) => (
          <Link key={sp.href} href={sp.href} className="set-hub-card">
            <span className="set-hub-icon">{sp.icon}</span>
            <span className="set-hub-label">{sp.label}</span>
            <span className="set-hub-desc">{sp.desc}</span>
          </Link>
        ))}
      </div>
    </>
  );
}
