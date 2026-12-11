import type { Metadata } from "next";

import { RobotsSettingsPage } from "@/components/robots-settings-page";

/* 爬虫规则子页仅站长可见 */
export const metadata: Metadata = { robots: { index: false, follow: false } };

export default function Page() {
  return (
    <div className="page-inner">
      <RobotsSettingsPage />
    </div>
  );
}
