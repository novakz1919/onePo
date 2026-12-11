// GET /api/public/site
// 每次页面加载都会调用本接口（hooks/use-site.tsx），因此也在这里做游客邮箱验证 Cookie 的
// 7 天滑动续期：访客在有效期内回访即自动延期，不额外增加请求。
// 响应带 Cache-Control: no-store / Vary: Cookie——内容随 Cookie 变化（Set-Cookie），不允许被缓存层复用。

import { getCloudflareContext } from "@opennextjs/cloudflare";
import type { NextRequest } from "next/server";

import { internalError, ok } from "@/lib/http";
import { getSettings, purgeWindowMs } from "@/lib/settings";
import { emailOkSetCookie, readVerifiedEmail } from "@/lib/visitor-verify";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest): Promise<Response> {
  const { env } = await getCloudflareContext();
  try {
    const settings = await getSettings(env);
    const verifiedEmail = await readVerifiedEmail(request, env);
    const renewed = verifiedEmail ? await emailOkSetCookie(env, request, verifiedEmail) : null;
    return ok(
      {
        siteName: settings.siteName,
        siteDesc: settings.siteDesc,
        ownerName: settings.ownerName,
        ownerTag: settings.ownerTag,
        linksOn: settings.linksOn,
        guestbookOn: settings.guestbookOn,
        aboutOn: settings.aboutOn,
        guestbookIntro: settings.guestbookIntro,
        logoUrl: settings.logoUrl,
        theme: settings.theme,
        turnstileSiteKey: env.TURNSTILE_SITE_KEY ?? "",
        purgeAfterMs: purgeWindowMs(env),
      },
      200,
      {
        "Cache-Control": "no-store",
        Vary: "Cookie",
        ...(renewed ? { "Set-Cookie": renewed } : {}),
      },
    );
  } catch (err) {
    return internalError(err);
  }
}
