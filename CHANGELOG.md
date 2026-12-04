# 变更记录

> 每次功能或逻辑增删时在本文件顶部追加条目（格式见 AGENTS.md §9）。
> 类型：`新增` / `变更` / `修复` / `移除` / `重构`。

## 2026-12-04

- **修复** 审查整改（9 维度审查发现的改进项，用户逐项拍板后统一修复）：① 删除 public/ 下 5 个零引用脚手架 SVG（file/globe/next/vercel/window.svg）；② Toast 容器加 role="status" aria-live="polite"（屏幕阅读器播报操作反馈）；③ markdown-renderer.test.ts 补 XSS 净化断言（raw HTML 剥离、javascript:/data: 链接 href 剥离、正常链接保留 rel 三连）+ 修正 0008 迁移注释（0001 未折叠三期列，ALTER 对全新/存量库均成立）；④ 帖子页无配图时 OG/Twitter 卡片回退站点 logo（layout 站点级兜底复用）；⑤ post-card 标题纯文本统一走 lib/excerpt.plainTextOf（消除自写简化正则的口径分叉）；⑥ 拆出 GuestbookMessage/GuestbookReply 子组件 + 新增 hooks/use-post-actions（post-card 与 post-detail 共享置顶/删除/恢复）；⑦ 新增迁移 0009_posts_feed_index（部分索引 idx_posts_feed(pinned, created_at) WHERE deleted_at IS NULL，列表排序免全表扫）；⑧ 触控目标提升（icon-btn/mc-nav 40px、c-del 36px、link 按钮 32px、em-del 26px、code-copy 28px）+ prefers-reduced-motion 降级规则。影响范围：public/、components/toast、components/markdown-renderer.test、migrations/0008 注释与 0009、app/post/[id]/page、components/post-card、components/post-detail、components/guestbook-page、hooks/use-post-actions、lib/migrations.test、app/globals.css。验证方式：npm run lint && npm run typecheck && npm run test 全绿 + dev 实测（XSS 探针确认 sanitize 实际行为后再定断言）。
- **新增** 设置页拆分为中枢 + 四个功能子页：/settings 中枢（站点设置 / 站长信息 / 评论管理 / 爬虫规则）；新增评论管理子页（/settings/comments）统一管理评论/留言/回复（通过/软删/恢复，含软删），未留邮箱游客以浏览器指纹（@fingerprintjs/fingerprintjs，MIT）区分。影响范围：app/settings/**、components/settings-hub、settings-page 迁移至 /settings/site、owner-settings-page、moderation-page、lib/moderation（listModerationItems）。验证方式：门禁全绿 + dev 实测。
- **新增** 爬虫规则子页（/settings/robots）：自定义 robots.txt 内容整体替换（设置键 robots_txt，空内容回退内置默认，可一键恢复默认），/robots.txt 路由读取设置下发。影响范围：lib/robots（新增）、app/robots.txt/route、components/robots-settings-page、lib/settings、lib/validate。验证方式：门禁全绿 + dev 实测 /robots.txt。
- **变更** 白名单（自动审核通过）判定排除已删除条目：isApprovedVisitor（留邮箱按邮箱、未留邮箱按指纹）仅统计「已审核通过且未删除」的评论/留言，某游客名下条目全部删除（含软删）后再次发言需重新审核。影响范围：lib/moderation。验证方式：SQL 语义探针（软删后徽标/白名单恢复）。
- **变更** 回复通知改为通知「直接被回复者」（reply_to_id 目标，留邮箱才发）：首发言游客的回复待审核通过后才发（approve 路由批量通过后统一通知），白名单游客的回复发表即发；站长评论/回复仍即时通知被回复者；游客每条评论/留言/回复照旧给站长发一封邮件 + 站内通知。影响范围：lib/moderation（approveGuestPending/notifyApprovedReplyTargets）、comments/messages 的 POST 与 approve 路由。验证方式：SQL 探针 + dev 实测。
- **变更** 未审核标识（「该游客任意一条审核通过后不再展示」）：评论管理子页条目与站长通知列表均按 visitor_key 判定（visitor_key 名下无任何已通过未删除条目时展示）。影响范围：lib/moderation（pending_badge）、app/api/admin/notifications（pending 下发）、notifications-page。验证方式：SQL 探针 + 门禁。
- **变更** login-pill 站长点击进入 /settings/owner（站长信息设置 + 登录信息）；游客「登录」维持直接跳转 Access 登录。影响范围：components/topbar、components/owner-settings-page（新增）。
- **新增** 迁移 0008_visitor_key_and_robots.sql：comments/messages/notifications 增 visitor_key 列（存量回填：邮箱→小写邮箱，无邮箱→email_hash），settings 增 robots_txt 键。影响范围：migrations/、lib/migrations.test.ts。验证方式：迁移链测试（全新环境一次建齐）。
- **新增** 安全关键模块单测：`lib/admin.test.ts`（verifyAccessJwt 以 node:crypto RSA 密钥对为 oracle 覆盖 JWKS 失败/有效/exp/aud/iss/nbf/alg/kid/签名篡改分支 + isCrossSiteRequest CSRF 判定）、`lib/moderation.test.ts`（审核白名单 SQL 口径与 visitorKeyOf 归组规则，D1 轻量桩）、`lib/notify.test.ts`（通知 INSERT 口径、60s/24h 去重查询、摘要截断）。影响范围：src/lib/*.test.ts。验证方式：`npm run test` 164 通过。
- **重构** 顶栏高度测量 effect 抽为共享 hook `hooks/use-topbar-height.ts`（settings-page 与 owner-settings-page 共用，消除约 30 行复制粘贴）。影响范围：两页面组件 + 新 hook。验证方式：lint + typecheck + test 全绿。
- **变更** 帖子页 SEO：`generateMetadata` 的 OG/Twitter 卡片带帖子配图（前 3 张，按请求 Host 拼绝对 URL）；页面注入 BlogPosting JSON-LD（headline/datePublished/dateModified/image/author=站长名）。影响范围：`app/post/[id]/page.tsx`。验证方式：lint + typecheck + test 全绿；页面级运行时待 dev 实测。
- **变更** 迁移 0001_init 基线加 DB 层 CHECK 长度约束（posts.md≤50000、comments/messages 的 name≤50/md≤10000/website≤200、links 各列）。注意：SQLite 不支持 ALTER TABLE ADD CONSTRAINT，存量库（含生产库）无法补加，约束仅对全新环境生效；应用层 validate.ts 仍为既有库唯一防线。影响范围：migrations/0001_init.sql。验证方式：迁移链测试（全新环境一次建齐）+ 门禁全绿。

## 2025-01-15

- **新增** 变更记录约束：功能或逻辑增删须在 CHANGELOG.md 顶部追加条目（含摘要、影响范围、验证方式）。影响范围：AGENTS.md（工作区根、开发/发布目录、AI 约束文件三份同步新增 §9）。验证方式：本文档创建即记录。
