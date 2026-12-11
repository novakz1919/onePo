/// <reference types="@cloudflare/workers-types" />

// @opennextjs/cloudflare 在全局声明了 interface CloudflareEnv（declare global）；
// 本文件与其做声明合并，为项目绑定补充精确类型。
// @cloudflare/workers-types 已作为 web 的直接 devDependency 安装（提供 D1Database/R2Bucket 等全局类型）。
interface CloudflareEnv {
  DB: D1Database;
  R2: R2Bucket;
  /** 仅本地开发：置 1 跳过 Access JWT 校验（生产环境严禁设置） */
  ADMIN_BYPASS?: string;
  TURNSTILE_SECRET?: string;
  /** 仅本地开发：无 TURNSTILE_SECRET 时置 1 跳过人机验证 */
  TURNSTILE_BYPASS?: string;
  TURNSTILE_SITE_KEY?: string;
  CF_ACCESS_TEAM_DOMAIN?: string;
  CF_ACCESS_AUD?: string;
  /** 软删清除窗口（毫秒），默认 7 天 */
  PURGE_AFTER_MS?: string;
}
