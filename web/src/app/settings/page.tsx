import type { Metadata } from "next";

import { SettingsPage } from "@/components/settings-page";

/* 设置页仅站长可见：禁止搜索引擎收录（robots.txt 同样 Disallow） */
export const metadata: Metadata = { robots: { index: false, follow: false } };

export default function Page() {
  return (
    <div className="page-inner">
      <SettingsPage />
    </div>
  );
}
