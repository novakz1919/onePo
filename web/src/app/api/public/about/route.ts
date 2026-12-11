// GET /api/public/about → { aboutMd, totalLikes, totalPosts, totalComments }；停用（about_on=0）→ 404

import { getCloudflareContext } from "@opennextjs/cloudflare";

import { getAboutData } from "@/lib/about";
import { fail, internalError, ok } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function GET(): Promise<Response> {
  const { env } = await getCloudflareContext();
  try {
    const data = await getAboutData(env);
    if (!data.aboutOn) return fail(404, "页面不存在");
    return ok({
      aboutMd: data.aboutMd,
      totalLikes: data.totalLikes,
      totalPosts: data.totalPosts,
      totalComments: data.totalComments,
    });
  } catch (err) {
    return internalError(err);
  }
}
