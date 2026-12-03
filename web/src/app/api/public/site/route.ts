// GET /api/public/site

import { getCloudflareContext } from "@opennextjs/cloudflare";

import { internalError, ok } from "@/lib/http";
import { getSettings, purgeWindowMs } from "@/lib/settings";

export const dynamic = "force-dynamic";

export async function GET(): Promise<Response> {
  const { env } = await getCloudflareContext();
  try {
    const settings = await getSettings(env);
    return ok({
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
    });
  } catch (err) {
    return internalError(err);
  }
}
