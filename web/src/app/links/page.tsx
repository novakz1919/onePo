import { headers } from "next/headers";
import { notFound } from "next/navigation";

import { LinksPage } from "@/components/links-page";
import { isAdminRequest } from "@/lib/admin";
import { getLinksForSSR } from "@/lib/ssr-data";

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ preview?: string }>;
}) {
  const preview = (await searchParams).preview === "1";
  const initial = await getLinksForSSR();
  if (!initial && !preview) {
    // 停用或读取失败：站长按客户端二判预览（?preview=1 或本机旁路），游客直接真 404
    const h = await headers();
    if (!(await isAdminRequest(new Request("https://internal.invalid/", { headers: h })))) notFound();
  }

  return (
    <div className="page-inner">
      <LinksPage initial={initial} />
    </div>
  );
}
