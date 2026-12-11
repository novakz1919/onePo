import type { Metadata } from "next";

import { OwnerSettingsPage } from "@/components/owner-settings-page";

/* 站长信息子页仅站长可见 */
export const metadata: Metadata = { robots: { index: false, follow: false } };

export default function Page() {
  return (
    <div className="page-inner">
      <OwnerSettingsPage />
    </div>
  );
}
