// GET /api/public/links → { links, linksFoot }；停用（links_on=0）→ 404

import { getCloudflareContext } from "@opennextjs/cloudflare";

import { fail, internalError, ok } from "@/lib/http";
import { getLinksData } from "@/lib/links";

export const dynamic = "force-dynamic";

export async function GET(): Promise<Response> {
  const { env } = await getCloudflareContext();
  try {
    const data = await getLinksData(env);
    if (!data.linksOn) return fail(404, "页面不存在");
    return ok({ links: data.links, linksFoot: data.linksFoot });
  } catch (err) {
    return internalError(err);
  }
}
