import type { Metadata } from "next";

import { ModerationPage } from "@/components/moderation-page";

/* 评论管理子页仅站长可见 */
export const metadata: Metadata = { robots: { index: false, follow: false } };

export default function Page() {
  return (
    <div className="page-inner">
      <ModerationPage />
    </div>
  );
}
