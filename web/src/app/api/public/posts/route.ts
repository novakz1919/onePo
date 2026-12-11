// GET /api/public/posts?page=N

import { getCloudflareContext } from "@opennextjs/cloudflare";
import type { NextRequest } from "next/server";

import { anonIdOf, internalError, ok, pageFrom, paged } from "@/lib/http";
import { listPostsToApi } from "@/lib/posts";

export async function GET(request: NextRequest): Promise<Response> {
  const { env } = await getCloudflareContext();
  try {
    const page = pageFrom(request.nextUrl.searchParams);
    const { items, total } = await listPostsToApi(env.DB, page, false, false, anonIdOf(request));
    return ok(paged(items, page, total));
  } catch (err) {
    return internalError(err);
  }
}
