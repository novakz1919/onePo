import { Suspense } from "react";
import type { Metadata } from "next";

import { NotificationsPage } from "@/components/notifications-page";

/* 通知页仅站长可见：禁止搜索引擎收录（robots.txt 同样 Disallow） */
export const metadata: Metadata = { robots: { index: false, follow: false } };

export default function Page() {
  return (
    <div className="page-inner">
      <Suspense fallback={null}>
        <NotificationsPage />
      </Suspense>
    </div>
  );
}
