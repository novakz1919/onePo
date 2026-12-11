# onePo 部署说明与教程

> 适用：本仓库 `web/`（Next.js 15 + @opennextjs/cloudflare，部署到 Cloudflare Workers + D1 + R2）。
> 文中 `example.com` 均为域名占位符，替换为你自己的域名；本项目通过 `routes` 绑定自定义域名，`workers.dev` 域名已禁用。

---

## 1. 前置条件

| 项 | 要求 |
|---|---|
| Cloudflare 账号 | 一个即可；免费计划全部够用（Workers 10 万请求/天、D1 5GB、R2 10GB、Access 50 用户、Turnstile 免费额度） |
| 域名 | 一个已托管在 Cloudflare 的域名（zone 的 DNS 由 CF 管理），下文以 `example.com` 指代 |
| Node.js | ≥ 20（建议 LTS），npm |
| 管理员邮箱 | 用于 Access 登录（一次性验证码 OTP，无需任何身份提供商） |

## 2. 架构速览

```
浏览器 ──→ Cloudflare Edge（example.com）
  ├─ 页面 + /api/public/*   公开（游客评论/留言/回复需邮箱所有权验证，见 §3.11）
  ├─ /api/admin/*           Access 强制登录（邮箱 OTP）→ 管理接口（Worker 内 JWT 二次校验）
  ├─ /favicon.ico           Worker 直接从 R2 出图（动态 favicon）
  ├─ /static/logo、/img/*   Worker 直接从 R2 出图（长缓存；/img/ 仅放行 posts/ 与 content/ 前缀）
  ├─ /avatar/<id>           游客头像反代（服务端按 id 查邮箱哈希 → 取 Gravatar 并缓存到 R2；取不到/非法 id 回退内置 SVG；
  │                         公开侧不下发邮箱哈希，访客 IP 也不直连 gravatar.com）
  ├─ /rss.xml、/sitemap.xml、/robots.txt  SEO 入口（动态生成，随 settings 与帖子变化）
  ├─ 写接口限流             评论/留言 6 次/10 分钟、点赞 30 次/10 分钟、邮箱验证码发码 5 次/10 分钟（按 IP）、
  │                         邮箱验证码按邮箱 5 次/小时、同一 IP 每日 20 封（超限 429）
  ├─ 安全响应头             所有 text/html 响应在 Worker 出口统一加 CSP（frame-ancestors 'none' 等）、
  │                         X-Frame-Options、Referrer-Policy、nosniff、HSTS
  └─ Cron（每小时）         软删除满 7 天硬删 + 清理 R2 + 清理过期限流窗口 + 清理过期邮箱验证码
                            + 存量游客邮箱加密回填（每轮 ≤20 行，回填后置空 email_plain）
```

单个 Workers 项目承载：Next.js SSR + API + Cron + R2 读写。不需要服务器、CI、数据库托管。

## 3. 一次性配置（约 15 分钟）

以下命令在 `web/` 目录执行。

### 3.1 安装依赖

```bash
npm install
```

### 3.2 登录 Cloudflare

```bash
npx wrangler login
```

（或设置环境变量 `CLOUDFLARE_API_TOKEN`，令牌需 Workers Scripts:Edit、D1:Edit、R2:Edit 权限。）

### 3.3 创建 D1 数据库

```bash
npx wrangler d1 create onepo-db
```

输出中包含 `database_id`，把它填进 `web/wrangler.jsonc` 的 `d1_databases[0].database_id`（仓库中该字段是占位 UUID `00000000-0000-0000-0000-000000000000`，替换为你自己的 ID 即可）。

### 3.4 创建 R2 存储桶

```bash
npx wrangler r2 bucket create onepo-assets
```

（桶名与 `wrangler.jsonc` 中 `r2_buckets[0].bucket_name` 一致即可，默认已写 `onepo-assets`。）

### 3.5 应用数据库迁移

```bash
npx wrangler d1 migrations apply DB --remote
```

（本地开发时改为 `--local`。）

### 3.6 配置 Turnstile（发送邮箱验证码前的人机验证）

1. 打开 [Cloudflare Dashboard](https://dash.cloudflare.com) → 侧栏 **Turnstile** → **Add widget**。
2. 配置：
   - Widget name：随意（如 `onepo-comments`）
   - **Domain**：填入站点域名 `example.com`（本地调试可加 `localhost`）
   - Widget Mode：**Managed**（推荐）
3. 创建后得到 **Site key** 与 **Secret key**：
   - Site key（公开）：写入 `web/wrangler.jsonc` 的 `vars.TURNSTILE_SITE_KEY`（仓库中为占位值 `YOUR_TURNSTILE_SITE_KEY`）；
   - Secret key（保密）：
     ```bash
     npx wrangler secret put TURNSTILE_SECRET
     ```

> 本项目的 `TURNSTILE_SECRET` 有三个用途：① 校验 Turnstile token；② 作为游客邮箱验证 Cookie（`email_ok`）与验证码哈希的 HMAC 密钥（见 §3.11）；③ 派生出游客邮箱密文（`email_enc`，AES-256-GCM）的加密密钥（域分隔 `email_enc:v1`）。因此它是**必填**项——缺失时游客既无法过人机验证，也无法验证邮箱。轮换该 secret 会让已签发的 `email_ok` Cookie 全部失效（访客需重新验证一次）；⚠️ 同时**库中已加密的邮箱将无法解密**（通知/回信退化为不发送，需访客重新留一次邮箱才会以新密钥重新落密文），请把轮换当作低频操作。

### 3.7 配置 Access（站长登录）

1. Dashboard → **Zero Trust**（首次进入按提示开通免费计划）→ **Access** → **Applications** → **Add an application** → 选 **Self-hosted**。
2. 表单关键项：
   - Application name：如 `onePo 管理端`
   - **Application domain**：`example.com`，**Path**：`/api/admin/*`（路径级保护，公开页面不受影响）
   - Session duration：建议 **1 month**（免频繁收验证码）
3. Policy：
   - Action：**Allow**
   - Include → Selector 选 **Emails** → 填你的管理员邮箱
   - （登录方式保持默认 **One-time PIN**，即邮箱验证码，零配置）
4. 创建后，在应用 **Overview** 页找到 **Application AUD** 值；Zero Trust 控制台可见你的**团队域名**（形如 `yourteam.cloudflareaccess.com`）。
5. 把两者交给 Worker（用于校验 Access 令牌）：

   ```bash
   npx wrangler secret put CF_ACCESS_TEAM_DOMAIN   # 填 yourteam.cloudflareaccess.com（不带 https://）
   npx wrangler secret put CF_ACCESS_AUD           # 填 Application AUD 字符串
   ```

> ⚠️ 安全要点：管理接口的鉴权是「双保险」——Access 在边缘强制登录，Worker 内再校验 Access JWT（fail closed）。**生产环境严禁设置 `ADMIN_BYPASS` / `TURNSTILE_BYPASS`**（它们只存在于本地 `.dev.vars`，`wrangler deploy` 不会上传 `.dev.vars`，但误用 `wrangler secret put ADMIN_BYPASS` 会全局关闭管理鉴权——每次部署前可用 `npx wrangler secret list` 核对，不应出现任何 `*_BYPASS` 项）。

### 3.8 邮箱通知（SMTP，站内配置）

站点后台「设置」页有「邮箱通知」区块，全部存 D1 `settings` 表（无需 wrangler secret）：

| 设置键 | 说明 |
|---|---|
| `notify_email` | 站长收件邮箱：新留言/评论/站长回复时收到通知 |
| `smtp_host` | 发件 SMTP 服务器（如 `smtp.qq.com`、`smtp.163.com`、`smtp.gmail.com`） |
| `smtp_port` | 465（隐式 TLS）/ 587（STARTTLS），默认 465 |
| `smtp_user` | SMTP 登录账号（Resend/SES 等与发件地址不同） |
| `smtp_from` | 发件地址（From）；留空则用 `smtp_user`。如 Resend 填已验签域名邮箱 `noreply@yourdomain.com` |
| `smtp_pass` | SMTP 密码/授权码（不回显；留空表示不修改） |

> 说明：Worker 用 `cloudflare:sockets` TCP 直连 SMTP 服务器，不依赖第三方邮件 API。QQ/163 邮箱请在邮箱设置里开启 SMTP 并生成**授权码**（用授权码而非登录密码）。Resend 的 SMTP 为 `smtp.resend.com:465`，账号 `resend`，密码为 API Key，发件地址填域名下邮箱。邮件事件：①游客评论/留言 → 站长；②游客内容审核通过 → 游客；③站长回复留言 → 游客；④游客邮箱验证码 → 游客（**同步发送**：发送失败会直接返回错误，并**作废本次验证码**）。前 3 类走 `ctx.waitUntil` 异步发送，失败不影响主流程。
>
> **SMTP 同时决定评论/留言的准入形态**（见 §3.11）：`smtp_host`/`smtp_user`/`smtp_pass` 三者齐全 **且 `TURNSTILE_SECRET` 已配置**（验证码 Cookie 用它签名）→ 游客必须先验证邮箱所有权才能发表；缺任一 → 无法完成验证，站点自动降级为「Turnstile 通过即可发表、内容强制人工审核」。

### 3.9 配置汇总表

| 名称 | 类型 | 位置 | 说明 |
|---|---|---|---|
| `TURNSTILE_SITE_KEY` | vars | wrangler.jsonc（或 `npx wrangler vars put`） | 公开，前端渲染 widget 用 |
| `TURNSTILE_SECRET` | secret | `wrangler secret put` | 服务端校验 |
| `CF_ACCESS_TEAM_DOMAIN` | secret | `wrangler secret put` | Access 团队域名——**必须是完整域名**（如 `yourteam.cloudflareaccess.com`，不带 https://；Worker 用它拼 JWKS 地址 `<域名>/cdn-cgi/access/certs` 并校验 iss=`https://<域名>`，写短了会 401）。与 Zero Trust 后台团队域名一字不差，否则 JWT 校验失败、管理端全部 401 |
| `CF_ACCESS_AUD` | secret | `wrangler secret put` | Access 应用 AUD（可从 Access 登录跳转 URL 的 `kid=` 参数提取：`https://<team>.cloudflareaccess.com/cdn-cgi/access/login/<host>?kid=<AUD>...`） |
| `PURGE_AFTER_MS` | vars（可选） | wrangler.jsonc | 软删清除窗口，默认 7 天（604800000），测试可调小；前端倒计时由 site 接口下发该值 |

### 3.10 写入限流与本地旁路生效条件（无需配置）

写接口限流实现在 `web/src/lib/rate.ts`，状态存 D1 `rate_limits` 表（固定窗口，按 `动作:客户端 IP` 计数）：

| 接口 | 限额 | 超限表现 |
|---|---|---|
| 评论 `POST /api/public/posts/{id}/comments` | 6 次 / 10 分钟 / IP | `429` + `Retry-After`（窗口剩余秒数） |
| 留言 `POST /api/public/messages` | 6 次 / 10 分钟 / IP | 同上 |
| 点赞 `POST /api/public/posts/{id}/like` | 30 次 / 10 分钟 / IP | 同上 |
| 发验证码 `POST /api/public/email/send-code` | 5 次 / 10 分钟 / IP；20 次 / 天 / IP；同邮箱 60 秒冷却 + 5 封 / 小时 | 同上（冷却与按邮箱上限见 §3.11） |
| 校验验证码 `POST /api/public/email/verify` | 10 次 / 10 分钟 / IP | 同上 |

（同邮箱的 60 秒冷却与每小时 5 封用 `email_codes` 行 / `emailCodeHourly:<邮箱>` 桶计数，不按 IP。）

- 站长豁免：带有效 Access JWT（或本机 `ADMIN_BYPASS`）的请求不计数、不拒绝。
- 过期窗口行由 Cron 每小时顺带清理（与软删清理同一任务），无需手工维护。
- 无 `cf-connecting-ip` 的请求（本地/直连）归入 `unknown` 桶：本地开发时同一动作共用一份额度，属预期。

`ADMIN_BYPASS` / `TURNSTILE_BYPASS` **仅在「请求来自本机（localhost/127.0.0.1）+ 无 `cf-connecting-ip` 头」时才生效**（`lib/admin.ts`、`lib/turnstile.ts` 中同一判定）。生产 Workers 请求一律带 `cf-connecting-ip`，因此即使误把变量配到线上也不会打开旁路（伪造 `Host: localhost` 同样无效）；`wrangler deploy` 也不会上传 `.dev.vars`。

### 3.11 游客邮箱所有权验证（评论/留言/回复准入）

**为什么**：修 SEC-001——游客身份原先以「自填邮箱」为唯一凭据，任何人只要知道某位老访客的邮箱，就能冒用其身份获得自动审核通过、头像与通知，并可用 `approved` 返回值探测「某邮箱是否曾被审核通过」。现在把「此浏览器已证明拥有该邮箱」交给服务端签名的 Cookie 承载，自填邮箱不再是凭据。

**游客侧流程**

1. 评论/留言/回复表单**邮箱必填**；点发表时直接提交，由服务端判定还缺什么。
2. 无有效验证 Cookie → 服务端返回 `403 { code: "email_unverified" }`，前端弹「验证邮箱」窗口：先过 **Turnstile**（发送验证码前的硬性前置，**每次发码都要过**，服务端不留任何免验状态），通过后请求发送 6 位验证码。
3. 验证码经**后台「邮箱通知」里配置的 SMTP** 发到该邮箱（**同步发送**，失败会明确报错并作废本次验证码；SMTP 客户端自带 20 秒超时上限，最坏情况访客会等这么久）。
4. 输入验证码 → 服务端校验通过后删除该码并下发 **`email_ok` Cookie**（HttpOnly、SameSite=Lax、7 天）。
5. 前端随即用同一条内容自动重提：Cookie 有效期内**免 Turnstile、免验证码**直接发表。
6. Cookie 有效期内每次回访都在 `GET /api/public/site` 与发表请求上**滑动续期 7 天**（该接口每次页面加载都会调用，不额外增加请求，响应带 `Cache-Control: no-store` / `Vary: Cookie`）。

**参数（代码常量，见 `src/lib/visitor-verify.ts`）**

| 项 | 值 |
|---|---|
| 验证码 | 6 位数字，10 分钟有效，一次性（成功即删） |
| 单码错误次数 | 5 次作废（换 IP 也绕不过，计数在库内） |
| 重发冷却 | 同邮箱 60 秒 |
| 频率上限 | 同邮箱每小时 5 封；同 IP 发码 5 次/10 分钟、每日 20 封；同 IP 校验 10 次/10 分钟 |
| Cookie 有效期 | 7 天，命中即滑动续期 |

**审核规则（自动通过白名单）**：只有当**邮箱所有权已验证**（Cookie 内签名邮箱与提交邮箱一致）且该邮箱名下曾有「已审核通过且未删除」的评论/留言时，游客内容才自动公开；否则进入待审核队列。站长内容始终自动通过。批量通过/通知/软删流程不变。

**签名与存储**：`email_ok` 值形如 `${exp}.${base64url(email)}.${sig}`，`sig = HMAC-SHA256(TURNSTILE_SECRET, "email_ok:<exp>:<email>")`；改邮箱、改有效期、换密钥都会失配（`src/lib/visitor-verify.ts`）。验证码只存 `HMAC(TURNSTILE_SECRET, "email_code:<email>:<code>")`，库内无明文；表 `email_codes`（迁移 `0010_email_verify.sql`），过期行由 Cron 顺带清理。

**降级路径（无法完成邮箱验证时）**：`smtp_host`/`smtp_user`/`smtp_pass` 任一为空，**或 `TURNSTILE_SECRET` 未配置**（Cookie 与验证码哈希都用它签名）→ 无法发码/签发验证结果，写接口自动回到旧流程：Turnstile 通过即可提交，但**强制待审核**（`approved` 恒 0，不参与白名单自动通过）。配齐后无需改代码，自动恢复「必须验证邮箱」的严格模式。⚠️ 该降级意味着「未验证邮箱的游客也能发言（仅进审核队列）」，如不需要可用 `guestbook_on`/页面开关或收紧审核策略规避。

**已知边界（不构成身份绕过，但需知情）**

- 验证码是**发到访客自填邮箱**的，因此知道某人邮箱的人可以触发「向该邮箱发一封验证码信」——受「同邮箱 5 封/小时 + 同 IP 每日 20 封 + 发码前 Turnstile」三重限制，无法用来群发；如担心被利用，调小 `lib/rate.ts` 的 `emailCodeSendDaily`。
- 同一邮箱的最新验证码可被知情者用 5 次错误尝试烧掉（码作废、需重新获取）：只影响该邮箱本次验证流程，**不能借此获得已验证身份**。冷却与每小时上限仍生效（锁定行保留 `created_at` 以守住 60 秒冷却）。
- 反过来，知道某人邮箱者可在一个小时内打满「同邮箱 5 封」上限，令该邮箱 1 小时内拿不到新码（定向干扰，非身份绕过）。如站点常受骚扰，可调小 `lib/rate.ts` 里的 `emailCodeHourly`。

**注意**：Cookie 是无状态签名，服务端不落会话表，因此**无法按人吊销**；需要全站失效时轮换 `TURNSTILE_SECRET`（所有已签发 Cookie 立即失效，访客需重新验证一次）。

### 3.12 游客头像反代与默认头像（SEC-003）

- 公开接口不再下发 Gravatar md5（可离线反查邮箱）：评论/留言每行带随机 `avatar_id`（迁移 `0011`），前端头像 URL 一律 `/avatar/<avatar_id>`。
- 该 Route（`src/app/avatar/[id]/route.ts`）在服务端用 `avatar_id` 反查 `email_hash`（`comments`/`messages` `UNION ALL`，两列均有索引），再由 Worker 取 `https://www.gravatar.com/avatar/<hash>?d=identicon&s=96`，按 `email_hash` 缓存到 R2 `avatar-cache/<hash>`（软 TTL 30 天：过期后台刷新，上游失败继续用旧图）。
- 非法/缺失 id 或上游取不到 → 返回内置默认头像 SVG（`public/default-avatar.svg`，与 `src/lib/default-avatar.ts` 的常量逐字一致，单测保证）。缓存头：图片 `public, max-age=86400`，回退 SVG `public, max-age=600`。
- 评论/留言表单内的头像预览使用固定 SVG 默认头像，浏览器不再实时请求 Gravatar。
- 代价：头像多一跳 Worker + R2 读；收益是访客 IP 与邮箱哈希都不再落到第三方，md5 也无法被离线反查。

## 4. 部署

```bash
npm run deploy
```

（等价于 `npm run lint && npm run typecheck && npm run test && opennextjs-cloudflare build && node scripts/check-smtp-bundle.mjs && npx wrangler d1 migrations apply DB --remote && opennextjs-cloudflare deploy`：先过 ESLint / 两套 tsconfig 类型检查 / 单元测试，再构建 + 校验 SMTP 产物 + 应用迁移 + 部署，任一步失败即中止。）

### 4.1 绑定自定义域名

本项目已在 `wrangler.jsonc` 中配置（`routes` + `custom_domain: true`）：

```jsonc
"routes": [
  { "pattern": "example.com", "custom_domain": true }
]
```

把 `pattern` 换成你的域名后执行 `npm run deploy`，Cloudflare 会自动挂载该自定义域名并配置 DNS 记录（需令牌含 `workers_routes:write` / `ssl_certs:write` 权限——`wrangler login` 的 OAuth 令牌已含）。换域名时改 `pattern` 再部署一次即可。

备选（Dashboard 手动路径）：Workers & Pages → 项目 `onepo` → **Settings** → **Domains & Routes** → **Add** → 选 **Custom Domain** → 填域名。

### 4.2 禁用 workers.dev 域名

`wrangler.jsonc` 已设置 `"workers_dev": false`——从配置层面禁用 workers.dev 域名，部署后项目不存在 workers.dev 公开地址。

可在 Dashboard → 项目 `onepo` → **Settings** → **Domains & Routes** 确认 workers.dev 路由显示为 Disabled。

> 说明：若上线初期想先通过 workers.dev 临时验证部署（再禁用），可把 `workers_dev` 改为 `true` 重新部署。管理接口有 Worker 内 JWT 双重校验（fail closed），workers.dev 域名下管理 API 一律 401，不存在裸奔风险；验证完成后改回 `false` 再部署一次即可。

### 4.3 后续更新

改完代码后重复 `npm run deploy` 即可；部署脚本已内置迁移应用（构建后、部署前自动执行 `npx wrangler d1 migrations apply DB --remote`，按文件名顺序应用**未执行过**的迁移，重复执行安全）。也可手动执行：

```bash
npx wrangler d1 migrations apply DB --remote
```

该命令按文件名顺序增量应用**未执行过**的迁移，重复执行安全（本地开发用 `--local`）。

现有迁移一览：

| 迁移 | 内容 |
|---|---|
| `0001_init.sql` | 初始 schema（已同步最终结构，供全新环境一次建齐） |
| `0002_approval_reply_mail.sql` | 审核/回复/邮箱相关列；相关列已折叠进 0001，本文件**不再 ADD COLUMN**（仅保留数据回填/种子/索引），保证全新环境可一次建齐 |
| `0003_reply_to.sql` | 评论 `reply_to_id`（「回复 #N.M」楼层引用） |
| `0004_rate_limit_and_indexes.sql` | 新增 `rate_limits` 表（限流计数）+ 查询索引（邮箱小写索引、通知 `(post_id, created_at)`），并删冗余索引 `idx_likes_post_anon` |
| `0005_post_title.sql` | 帖子可选标题 `posts.title`（`NULL` = 无标题；有标题时时间线展示「标题 + 摘要 + 阅读全文」） |
| `0006_owner_tag.sql` | 站长标识 `settings.owner_tag`（站长评论/回复名称后缀） |
| `0007_message_reply_to.sql` | 留言 `reply_to_id`（「回复 #N.M」楼层引用与通知目标） |
| `0008_visitor_key_and_robots.sql` | `comments`/`messages`/`notifications` 增 `visitor_key`（游客归组：归一化邮箱；历史数据可能为浏览器指纹）+ `settings.robots_txt`（爬虫规则自定义内容） |
| `0009_posts_feed_index.sql` | 列表排序部分索引 `idx_posts_feed(pinned, created_at) WHERE deleted_at IS NULL`（免全表扫） |
| `0010_email_verify.sql` | 新增 `email_codes` 表（游客邮箱验证码：只存带服务端密钥的 HMAC、`attempts` 计数、`expires_at`）+ 索引（取最新码、过期清理） |
| `0011_email_enc_avatar_and_hash_keys.sql` | 游客邮箱改存 AES-GCM 密文列 `email_enc`（明文行由 Cron 分批回填后置空 `email_plain`）；每行发随机 `avatar_id`（`/avatar/<id>` 反代用，存量行就地补随机值 + 唯一索引）；白名单改为按 `email_hash` 判定（补哈希索引）；`visitor_key` 里的历史明文邮箱改写为哈希（通知表先按旧明文键映射，保留未读角标关联）。不删任何行 |

> ⚠️ **升级既有库**：`npm run deploy` 已自动执行 `migrations apply`；若手动部署（跳过脚本），必须先执行 `npx wrangler d1 migrations apply DB --remote`——缺 `rate_limits` 表时评论/留言/点赞会 500，缺 `reply_to_id` 时评论列表查询报错，缺 `posts.title` 时发帖/改帖接口报错，缺 `email_codes` 表时游客无法验证邮箱（评论/留言会退回待审核或直接报错），缺 `email_enc`/`avatar_id` 时评论/留言写入直接 500、头像接口全部回退默认 SVG。

> **Windows 下构建注意（实测）**：部分受限终端/沙箱环境中，原生构建工具（esbuild 等）写入系统 `%TEMP%` 会被拒（`Failed to write to output file ... Access is denied`），而写入项目目录正常。此时把临时目录指到项目内再部署即可：
>
> ```powershell
> New-Item -ItemType Directory -Force .tmp | Out-Null
> $env:TEMP = (Get-Item .tmp).FullName; $env:TMP = $env:TEMP
> npm run deploy
> ```
>
> 部署完成后可删除 `.tmp` 目录。无此限制的环境（普通终端/WSL）不需要这步。

### 4.4 SEO 入口（sitemap / robots）

两个动态 Route Handler（`src/app/sitemap.xml/route.ts`、`src/app/robots.txt/route.ts`），均 `dynamic = "force-dynamic"`，读 D1 settings 与帖子表，不做构建期静态生成：

| 路径 | 内容 |
|---|---|
| `/sitemap.xml` | `application/xml` 的 `urlset`：`/` + 按开关启用的 `/guestbook`、`/links`、`/about` + 最近 1000 条未软删帖子 `/post/{id}`（`lastmod` = `updated_at` 转 ISO）；`Cache-Control: public, max-age=600` |
| `/robots.txt` | `text/plain`：`User-agent: *`、`Allow: /`、`Disallow: /settings`、`Disallow: /notifications`、`Disallow: /api/`、`Sitemap: https://<host>/sitemap.xml`（host 取请求 Host 头） |

站点级 metadata 在 `src/app/layout.tsx`（`metadataBase`、title 模板「页面名 · 站点名」、两套 `themeColor`），帖子详情页 `generateMetadata` 输出 title/description/canonical/OpenGraph；`/settings`、`/notifications` 页面级 `robots: noindex, nofollow`。部署后可 `curl -I https://example.com/sitemap.xml` 与 `curl https://example.com/robots.txt` 核对。

## 5. 首次使用向导

1. 访问 `https://example.com` —— 公开首页正常展示。
2. 点右上角齿轮进入设置页 → 会被引导到 Access 登录页 → 输入管理员邮箱收验证码 → 登录后回到站点。
3. 设置页：上传 Logo（自动同步为 `/favicon.ico`）、填站名/站长用户名/站点描述、打开需要的页面开关。
4. 发布第一条内容（正文 Markdown + 可附图，浏览器端自动压缩后上传）。
5. 游客视角测试：无痕窗口打开站点 → 填昵称 + 邮箱发表评论 → 弹出「验证邮箱」→ 过人机验证 → 收验证码 → 输入后自动发表（再发第二条应免人机验证）→ 登录窗口看铃铛未读角标与通知页。

## 6. 部署验证清单

| # | 检查项 | 方法 |
|---|---|---|
| 1 | 游客必须先验证邮箱所有权才能发表 | 无痕窗口提交评论：未验证 → 弹「验证邮箱」（先人机验证再收码）；验证通过后自动发表，第二条免人机验证 |
| 2 | 管理接口未登录被拦截 | `curl -I https://example.com/api/admin/whoami` → 302 到 cloudflareaccess.com 登录页 |
| 3 | 登录后管理功能可用 | 发布/编辑/删除/置顶/恢复、友链、通知 |
| 4 | 软删除行为 | 删除帖子后：游客立即不可见；站长视角见删除线+「将于 X 天后清除」+恢复按钮；恢复后游客可见 |
| 5 | Logo → Favicon | 上传 logo 后 `curl -I https://example.com/favicon.ico` 返回 200（缓存最长 1 小时，可强刷） |
| 6 | 图片链路 | 发布带图内容后 `https://example.com/img/<key>` 200 且带 `cache-control` 长缓存头 |
| 7 | Cron 清理 | Workers & Pages → onepo → Settings → **Cron Triggers** 可查看最近运行记录；快速验证：把某条软删帖的 `deleted_at` 改早，等下一个整点 |
| 8 | 7 天清理连 R2 | 删除带图内容，改早 `deleted_at`，整点后确认图片 URL 404 且 R2 桶中对象消失 |
| 9 | workers.dev 已禁用 | 项目 Settings → Domains & Routes 中 workers.dev 路由为 Disabled |
| 10 | sitemap 可访问且条目正确 | `curl https://example.com/sitemap.xml` → 200 且以 `</urlset>` 结尾；关闭的页面开关对应条目消失 |
| 11 | robots 屏蔽站长页 | `curl https://example.com/robots.txt` → 含 `Disallow: /settings`、`Sitemap: https://example.com/sitemap.xml` |
| 12 | 写接口限流生效 | 无痕窗口连续提交第 7 条评论 → 429 + `Retry-After`；站长登录态不受限 |
| 13 | 邮箱验证 Cookie 生效且免人机验证 | 验证通过后在开发者工具确认 `email_ok`（HttpOnly、Max-Age 604800）；刷新页面 → 响应头带续期 `Set-Cookie`；同一邮箱再评论无需人机验证 |
| 14 | 验证码频率与错误上限 | 同一邮箱 60 秒内再点发送 → 429；连错 5 次 → 「验证码错误次数过多，请重新获取」 |
| 15 | HTML 安全响应头 | `curl -I https://example.com/` → 含 `x-frame-options: DENY`、`content-security-policy: ... frame-ancestors 'none' ...`、`x-content-type-options: nosniff`、`strict-transport-security`；`curl -I https://example.com/api/public/site`（JSON）不带这些头 |
| 16 | 头像反代与邮箱密文 | 评论列表头像 URL 为 `/avatar/<32位hex>`；该 URL 200 且 `content-type` 是图片；`npx wrangler d1 execute DB --remote --command "SELECT email_hash, avatar_id, email_enc, email_plain FROM comments ORDER BY id DESC LIMIT 3"` 新写入行 `email_plain` 为 NULL、`email_enc` 以 `v1.` 开头（存量行待 Cron 回填，属正常） |

验证第 7/8 条的快捷命令（把 `X` 换成帖子 id）：

```bash
npx wrangler d1 execute DB --remote --command "UPDATE posts SET deleted_at = 1234 WHERE id = X"
```

## 7. 本地开发

```bash
npm run dev     # = opennextjs-cloudflare dev，默认 http://localhost:8787
```

- 首次：`npx wrangler d1 migrations apply DB --local` 初始化本地 D1（存于 `.wrangler/`）。
- `web/.dev.vars`（从 `.dev.vars.example` 复制，已 gitignore）可含 `ADMIN_BYPASS=1`、`TURNSTILE_BYPASS=1`：本地跳过 Access/Turnstile 真实校验，方便联调。删除这两个值即走真实校验（需要真实 secret）；两个旁路仅在本机且无 `cf-connecting-ip` 时生效（见 §3.10）。
- 本地门禁（与 `npm run deploy` 前置步骤一致）：`npm run lint && npm run typecheck && npm run test`；单测文件与源码同目录（`src/**/*.test.ts`），`tsx --test` 直接跑 TS。
- 本地 R2 由 Miniflare 自动模拟，无需配置。
- 本地首次跑库结构变更同样用 `npx wrangler d1 migrations apply DB --local`（0001→0011 按序应用）。
- **本地测邮箱验证**：本地 `settings` 表默认没有 `smtp_pass`，因此 `smtpConfigured()` 为 false → 写接口走降级路径（Turnstile 通过即可发表、强制待审核），配合 `TURNSTILE_BYPASS=1` 可一条龙发完。要联调完整验证码流程，需在后台设置页填好真实 SMTP（会真的发信），或临时用收信测试服务；`TURNSTILE_SECRET` 已在 `.dev.vars` 中时签名密钥可用（缺失则邮箱验证整体 503）。

## 8. 备份与恢复

> 本项目**不内置自动备份**（原「每周导出全库 JSON 到 R2」与 `/img/` 同桶出图叠加，构成未授权读全库通路，已移除）。需要备份时手动导出即可：

- **手动导出**：`npx wrangler d1 export DB --remote --output=backup.sql`
- **恢复**：`npx wrangler d1 execute DB --remote --file=backup.sql`
- 图片/logo/favicon 本身在 R2 中，D1 导出 + R2 对象即完整站点状态。
- 历史库中可能残留一行 `settings.last_backup_at`（无害；可删除：`npx wrangler d1 execute DB --remote --command "DELETE FROM settings WHERE key = 'last_backup_at'"`）。

## 9. 常见问题（FAQ）

| 现象 | 原因与处理 |
|---|---|
| 管理接口 401 | ① `CF_ACCESS_TEAM_DOMAIN` 必须为**完整域名**（如 `yourteam.cloudflareaccess.com`）；② `CF_ACCESS_AUD` 可从 Access 登录跳转 URL 的 `kid=` 参数提取；③ 已登录仍 401 时运行 `npx wrangler tail` 查看 `admin_auth_fail:<原因码>`（header/exp/aud/iss/nbf/jwks/sigverify），按码定位。Access 应用 Path 应为 `/api/admin/*` |
| 管理操作 403「请求来源不受信任」 | 管理写接口的 CSRF 防线拒绝了请求：curl 调试需加 `-H "X-Requested-With: fetch"`；正常浏览器内操作不受影响 |
| 登录后又变游客 | Access 会话过期（默认 24h，建议改 1 month）；清除站点 cookie 重新登录 |
| 评论提示「人机验证失败」 | Turnstile widget 的 Domain 列表是否包含站点域名（`example.com`）；`TURNSTILE_SECRET` 是否正确 |
| 游客收不到邮箱验证码 | ① 后台设置页 `smtp_host`/`smtp_user`/`smtp_pass` 是否齐全（缺任一项会走降级路径，不会发码）；② 站点后台邮箱通知的测试发信是否成功；③ 是否在 60 秒冷却 / 每小时 5 封 / 每 IP 每日 20 封上限内（会 429）；④ 检查垃圾邮件目录 |
| 发表评论一直弹「验证邮箱」 | Cookie 是否被浏览器拦截（隐私模式/第三方 Cookie 限制）；`TURNSTILE_SECRET` 是否变更导致旧 Cookie 失签——重新验证一次即可 |
| 弹「验证邮箱」但发码报「暂不可用」 | `TURNSTILE_SECRET` 未配置（Cookie 签发与验证码哈希都依赖它）。此状态下写接口本应自动走降级（Turnstile + 强制待审），若仍看到该提示说明 `TURNSTILE_SITE_KEY`/`TURNSTILE_SECRET` 组合不一致，按 §3.6 补齐后重试 |
| 填了 SMTP 仍要求过 Turnstile 且直接待审核 | 说明走了降级路径：检查 `TURNSTILE_SECRET` 是否存在（`npx wrangler secret list`），以及 `smtp_host`/`smtp_user`/`smtp_pass` 三者是否都非空 |
| `email_codes` 表不存在导致 500 | 未应用迁移 0010：`npx wrangler d1 migrations apply DB --remote` |
| 站长评论/回复不受邮箱验证影响 | 站长走 `/api/admin/*`（Access 鉴权），不要求邮箱验证；游客表单在站长登录态下也自动以站长身份提交 |
| favicon 更新不及时 | 缓存 1 小时，强刷（Ctrl+F5）即可 |
| 图片 404 | 检查 `wrangler.jsonc` R2 桶名与实际一致；key 是否被 7 天清理删除 |
| 页面显示「人机验证未配置」 | 生产未配置 `TURNSTILE_SECRET`（或误设了 `TURNSTILE_BYPASS`） |
| Windows 下构建报路径错误 | 优先试 §4.3 的 `$env:TEMP` 指向项目内目录方案；仍失败再考虑在 WSL2 里执行 `npm run deploy`（OpenNext 个别版本对 Windows 路径兼容有限） |
| `migrations apply` 报 `duplicate column name: X` | 历史手工执行过该迁移（`wrangler d1 execute --file`）但未记录进 `d1_migrations`。先确认列已存在（如 `SELECT name FROM pragma_table_info('comments')`），再手动标记：`npx wrangler d1 execute DB --remote --command "INSERT INTO d1_migrations (name, applied_at) VALUES ('0003_reply_to.sql', CURRENT_TIMESTAMP)"`（替换为对应文件名），随后重跑 `npm run deploy` |
| Cron 没有执行 | 免费计划 Cron 每小时一次正常；在 Cron Triggers 页面看最近执行记录 |

## 10. 常见维护

- **升级依赖**：`npm update` 后 `npm run deploy`；重大升级（Next/OpenNext 大版本）先在本地 `npm run dev` 验证。
- **清空回收站测试**：见验证清单第 7 条；正式环境无需干预（自动 7 天清除）。
- **更换管理员邮箱**：Access 应用 → Policy → 修改 Emails 列表，立即生效。
- **下架站点**：Dashboard 删除 Worker 项目 + D1 数据库 + R2 桶即可（D1 有 7 天可恢复窗口）。
