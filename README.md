# onePo

单用户个人博客：发帖、图片与视频、评论、留言板、友链、点赞、通知与邮件提醒；站长用 Cloudflare Access 的邮箱一次性验证码登录后台。

整套站点只跑在一个 **Cloudflare Worker** 上——Next.js 15（App Router）经 `@opennextjs/cloudflare` 部署，页面、接口、定时任务与图床同源；不需要服务器、容器、托管数据库、独立对象存储或 CI 流水线。

## 全依托 Cloudflare 运行

前提只有一个：域名托管在 Cloudflare。之后从边缘计算到数据、存储、登录、防刷、定时清理，全部由同一账号下的 Cloudflare 服务承担。

| 服务 | 在本项目里的角色 |
|---|---|
| **Workers** | 唯一的运行单元。SSR 页面、Route Handlers（`/api/public`、`/api/admin`）、R2 出图与 Cron 定时任务都在同一个 Worker 里；`custom-worker.ts` 是自定义入口，媒体/静态路径自己处理，其余请求原样交给 OpenNext 生成的 handler |
| **Workers 静态资源** | 构建产物 `.open-next/assets` 通过 `ASSETS` 绑定直出，与页面同域同项目 |
| **D1** | 全部业务数据：帖子、图片索引、评论、留言、友链、点赞、通知、站点设置、限流窗口、邮箱验证码；迁移在 `web/migrations/`，访问一律 `prepare().bind()` 参数化 |
| **R2** | 图床与站点资源：内容图片/视频（`posts/<id>/`、`content/`）、站点 Logo（`site/logo`）、动态 favicon（`site/favicon.ico`） |
| **Cron Triggers** | 每小时一次：软删除满 7 天的内容硬删、连带清理 R2 对象、回收过期的限流窗口与过期邮箱验证码 |
| **Cloudflare Access（Zero Trust）** | 后台唯一入口。`/api/admin/*` 在边缘被强制登录（邮箱 OTP，不维护任何密码），Worker 内再校验一次 Access JWT，secret 缺失即 401（fail closed） |
| **Turnstile** | 发送邮箱验证码前的服务端人机验证。**每次发码都必须过**（无免验状态）；验证通过后签发 `email_ok` Cookie，7 天内发表评论/留言不再需要人机验证 |
| **Cloudflare 边缘** | 自定义域名（`workers_dev` 已关闭）承接流量与 TLS；请求全程只经过 Cloudflare 边缘，没有跨服务网络跳转 |

由此得到：

- **零运维面**：没有服务器、Docker、数据库实例和 CI。`npm run deploy` 一条命令完成 lint/typecheck/test → OpenNext 构建 → SMTP 产物护栏 → D1 迁移 → 部署。
- **无状态**：Worker 不持本地磁盘，状态只在 D1 与 R2；重启与扩缩容交给平台。
- **免费计划即可跑起来**：单 Worker + D1 + R2 + Access + Turnstile，具体额度以 Cloudflare 侧说明为准；不够时升级同一账号下的服务即可，不用换架构。

站外依赖只有两处，且都可以不用：邮件通知走你自己填的 SMTP 账号（未配置就不发信），游客头像由本站 `/avatar/<不透明 id>` 反代 Gravatar（邮箱哈希只留在服务端，页面与接口都不下发；取不到时回退内置 SVG 默认头像）。

## 博客的特点

### 写作

- **Markdown 全文**（GFM：表格、任务列表、删除线等），发布框实时统计字数，正文上限 5 万字符，媒体用标准图片语法插入
- **可选标题**：写了标题就是文章——时间线只展示「标题 + 约 3 行完整句摘要 + 阅读全文」；不写标题就是随手短帖，正文照常铺开
- **媒体托盘**：选完文件立刻串行上传，拿到地址后点「插入」才写进当前光标处，未插入的媒体不会随发布提交
- **草稿本地留存**：正文与标题分开存在浏览器里，误关页面不丢

### 图片与视频

- **上传前压缩**：浏览器端 canvas 把图片压到最长边 1600px、优先 WebP（不支持则 JPEG），单图 ≤ 10MB
- **视频不二次编码**，单文件 ≤ 50MB，支持 mp4 / webm / mov
- **连续媒体自动成组**：正文里连续的纯图片/视频段落并排成横向轮播，点击图片开全屏灯箱
- **直出 + Range**：Worker 直接从 R2 出图并带 `immutable` 长缓存；视频支持 HTTP Range（拖动进度、iOS 原生播放）
- 服务端按 MIME 白名单 + 文件魔数双重校验；`/img/` 只放行内容图片/视频前缀，Logo 与 favicon 不可经该路径读取

### 时间线

- 分页浏览（每页 10 条）、置顶、点赞、评论数
- **点赞**：Cookie 级匿名防重，前端乐观更新、失败回滚；站长自己的请求豁免限流
- **软删除**：帖子/评论/留言删除后只打标记，7 天内原地可恢复；期满由 Cron 连同 R2 里的媒体一起彻底清除

### 评论与留言板

- 游客填昵称 + 邮箱（必填）即可留言；邮箱经验证码验证所有权后 7 天内免重复验证；邮箱不公开（库内只存哈希与 AES-GCM 密文），头像由本站反代 Gravatar 生成，评论框内预览用固定 SVG 默认头像
- **一层楼中楼**：回复挂在所属顶层评论下，带「回复 #N.M」引用标记
- **审核制**：站长内容直接通过；**已验证邮箱**且该邮箱此前有过已审核内容后自动放行；其余进待审队列，站长在页面上就地「未审核 → 通过 / 删除 / 恢复」
- **站长回复**：评论区与留言板都能直接回复，游客会收到邮件通知

### 页面与开关

- 友链（名称/链接/头像）、留言板（介绍文案可配）、关于页（Markdown 编辑）
- 三个页面都能在设置里一键开关，导航、`/sitemap.xml` 与页面本身同步变化

### 通知与邮件

- **站内通知**：新评论、新回复、新点赞、新留言；按「今天 / 更早」分组，铃铛显示未读数，进入页面即全部标已读
- **去重**：同一条内容 60 秒内不重复通知，点赞通知每帖 24 小时最多一条
- **邮件**：站长收到新评论/回复/留言提醒，游客收到「审核通过」与「站长回复」通知；模板贴合站点样式，发送走 `waitUntil`，失败不影响主流程

### 后台（站长）

- **无密码登录**：Cloudflare Access 邮箱一次性验证码，不存密码、不接第三方身份提供商
- **站点设置**：站名、站长名、站点描述、默认主题、Logo（上传后自动生成 64×64 方形 favicon）、SMTP 与通知邮箱，全存 D1；SMTP 密码只写不读，任何 GET 都只回空串
- **内容维护**：置顶 / 编辑 / 删除 / 恢复，以及评论、留言的审核队列，都在对应页面就地完成

### 外观与 SEO

- 浅色/深色双主题：首帧用站点默认主题，之后按本地选择接管，按 `d` 键快速切换
- 移动端自适应；原生 CSS，无 UI 框架，图片懒加载、灯箱、Toast 都是自写组件
- 动态 `/sitemap.xml`（首页 + 启用的静态页 + 最近 1000 条帖子）、`/robots.txt`、`/rss.xml`（最近 20 条）
- 站点级与帖子级 OpenGraph / Twitter Card / canonical，标题模板「页面名 · 站点名」
- 代码块带语言标签与一键复制；正文外链统一 `nofollow noopener noreferrer`

## 技术栈

Next.js 15 · React 19 · TypeScript · @opennextjs/cloudflare · Cloudflare Workers / D1 / R2 / Cron Triggers / Access / Turnstile · 原生 CSS

## 目录结构

```
onepo/
├─ docs/
│  └─ DEPLOY.md          部署教程（一次性配置、验证清单、FAQ）
└─ web/                  应用本体
   ├─ src/app/           页面与 Route Handlers（/api/public、/api/admin）
   ├─ src/components/    前端组件
   ├─ src/lib/           数据访问、鉴权、限流、SMTP、图片、校验等
   ├─ src/hooks/         React hooks（站点信息、管理员态、主题）
   ├─ migrations/        D1 迁移（0001 为最终基线，0002–0005 为增量）
   ├─ public/            静态资源
   ├─ scripts/           构建产物护栏（SMTP 打包校验）
   ├─ custom-worker.ts   OpenNext 自定义 Worker 入口（R2 出图 + Cron 清理）
   ├─ wrangler.jsonc     Workers / D1 / R2 / Cron / 域名配置（含待替换的占位值）
   └─ .dev.vars.example  本地开发旁路示例
```

## 本地开发

要求 Node.js ≥ 20。

```bash
cd web
npm install

# 本地 D1 初始化（数据落在 .wrangler/）
npx wrangler d1 migrations apply DB --local

# 复制本地旁路配置（Windows 用 Copy-Item .dev.vars.example .dev.vars）
cp .dev.vars.example .dev.vars

npm run dev                       # http://localhost:8787（Workers 模拟环境）
```

- `.dev.vars` 中的 `ADMIN_BYPASS=1` / `TURNSTILE_BYPASS=1` 只在「请求来自本机 + 无 `cf-connecting-ip`」时生效，部署到 Workers 后请求一律带该头，误配也不会放行。**生产环境严禁设置这两个变量**。
- 本地 R2 由 Miniflare 自动模拟，无需配置。

## 常用命令

| 命令 | 作用 |
|---|---|
| `npm run dev` | 本地开发服务器（Workers 模拟环境） |
| `npm run lint` | ESLint（`custom-worker.ts` 不在覆盖内，改动后需人工核对） |
| `npm run typecheck` | TypeScript 检查（页面/接口 + `tsconfig.worker.json` 两套配置） |
| `npm run test` | 单元测试（`tsx --test`，与源码同目录的 `src/**/*.test.ts`） |
| `npm run build` | `next build` 产物检查 |
| `npm run preview` | 以 Workers 运行时预览构建产物 |
| `npm run deploy` | `lint` → `typecheck` → `test` → OpenNext 构建 → SMTP 产物校验 → 应用 D1 迁移 → 部署 |

## 部署

完整步骤见 **[docs/DEPLOY.md](docs/DEPLOY.md)**。简而言之：

1. 准备 Cloudflare 账号与一个托管在 Cloudflare 的域名；
2. `wrangler d1 create onepo-db`、`wrangler r2 bucket create onepo-assets`；
3. 把生成的 ID/Site Key 填进 `web/wrangler.jsonc` 的三处占位值（`routes` 域名、`d1_databases.database_id`、`vars.TURNSTILE_SITE_KEY`）；
4. 创建 Turnstile widget，用 `wrangler secret put` 配置 `TURNSTILE_SECRET`、`CF_ACCESS_TEAM_DOMAIN`、`CF_ACCESS_AUD`；
5. 在 Zero Trust 为 `/api/admin/*` 建 Access 应用并放行管理员邮箱；
6. `cd web && npm run deploy`。

部署配置汇总：

| 名称 | 类型 | 说明 |
|---|---|---|
| `TURNSTILE_SITE_KEY` | vars | 公开，前端渲染 Turnstile widget |
| `TURNSTILE_SECRET` | secret | 服务端校验 Turnstile；同时作为游客邮箱验证 Cookie（`email_ok`）与验证码哈希的 HMAC 密钥，**必填** |
| `CF_ACCESS_TEAM_DOMAIN` | secret | Access 团队域名（如 `yourteam.cloudflareaccess.com`） |
| `CF_ACCESS_AUD` | secret | Access 应用的 Application AUD |
| `PURGE_AFTER_MS` | vars（可选） | 软删清除窗口，默认 7 天（604800000） |
| SMTP 相关 | 后台「设置」页 | 存放在 D1 `settings` 表，无需 wrangler secret |

## 安全说明

- 管理接口双层防护：Access 在边缘强制登录，Worker 内再校验 Access JWT（未配置 secret 时一律 401，fail closed）。
- 管理写接口额外校验 Origin / `Sec-Fetch-Site` / `X-Requested-With: fetch`（CSRF 防线）。
- 游客评论/留言/回复**邮箱必填且需验证所有权**：验证码经后台 SMTP 发送（发码前必过 Turnstile），通过后服务端签发 HMAC 签名的 `email_ok` Cookie（HttpOnly，7 天滑动续期）；有效期内发表免 Turnstile、免验证码。自填邮箱不再是身份凭据——只有「已验证邮箱 + 该邮箱名下有已审核未删除内容」才自动公开，否则进审核队列。SMTP 未配置时降级为「Turnstile 通过 + 强制待审核」。
- 游客点赞：按 IP 固定窗口限流（30 次/10 分钟）；评论/留言 6 次/10 分钟，邮箱验证码发码 5 次/10 分钟（按 IP）、同邮箱 5 封/小时、同一 IP 每日 20 封。
- `/img/` 只放行内容图片/视频前缀，Logo 与 favicon 不可经该路径读取；媒体上传走 MIME 白名单 + 文件魔数双重校验。
- 游客邮箱在 D1 只留 `email_hash` 与 AES-GCM 密文（`email_enc`，密钥由 `TURNSTILE_SECRET` 域分隔派生，见 DEPLOY「密钥轮换」）；白名单只按哈希判定，存量明文由 Cron 分批加密回填后置空。
- 所有 HTML 响应在 `custom-worker.ts` 出口统一加安全头：CSP（`frame-ancestors 'none'` 等）、`X-Frame-Options: DENY`、`Referrer-Policy: strict-origin-when-cross-origin`、`X-Content-Type-Options: nosniff`、HSTS。
- 所有 D1 访问走 `prepare().bind()` 参数化查询。
