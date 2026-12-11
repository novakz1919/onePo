import type { Metadata } from "next";

import { SettingsPage } from "@/components/settings-page";

/* 站点设置子页仅站长可见 */
export const metadata: Metadata = { robots: { index: false, follow: false } };

export default function Page() {
  return (
    <div className="page-inner">
      <SettingsPage />
    </div>
  );
}
