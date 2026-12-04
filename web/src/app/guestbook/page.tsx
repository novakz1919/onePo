import { headers } from "next/headers";
import { notFound } from "next/navigation";

import { GuestbookPage } from "@/components/guestbook-page";
import { isAdminRequest } from "@/lib/admin";
import { getMessagesForSSR } from "@/lib/ssr-data";

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ gp?: string; preview?: string }>;
}) {
  const sp = await searchParams;
  const pageRaw = parseInt(sp.gp ?? "1", 10);
  const page = Number.isFinite(pageRaw) && pageRaw > 0 ? pageRaw : 1;
  const preview = sp.preview === "1";

  const initial = await getMessagesForSSR(page);
  if (!initial && !preview) {
    // 停用或读取失败：站长按客户端二判预览（?preview=1 或本机旁路），游客直接真 404
    const h = await headers();
    if (!(await isAdminRequest(new Request("https://internal.invalid/", { headers: h })))) notFound();
  }

  return (
    <div className="page-inner">
      <GuestbookPage initial={initial} initialPage={page} />
    </div>
  );
}
