import type { Metadata } from "next";

import { SettingsHub } from "@/components/settings-hub";

/* 设置中枢仅站长可见：禁止搜索引擎收录（robots.txt 同样 Disallow） */
export const metadata: Metadata = { robots: { index: false, follow: false } };

export default function Page() {
  return (
    <div className="page-inner">
      <SettingsHub />
    </div>
  );
}
