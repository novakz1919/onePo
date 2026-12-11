// 输入校验单测：逐分支锁定 validate.ts 契约（错误文案 + 解析结果形状）。

import assert from "node:assert/strict";
import { test } from "node:test";

import {
  COMMENT_MD_MAX,
  LINK_AVATAR_MAX,
  LINK_NAME_MAX,
  LINK_URL_MAX,
  NAME_MAX,
  OWNER_TAG_MAX,
  POST_TITLE_MAX,
  SITE_DESC_MAX,
  WEBSITE_MAX,
  emailError,
  mdLengthError,
  nameError,
  normalizePostTitle,
  parseAdminCommentMd,
  parseLink,
  parseSitePatch,
  parseVisitorFields,
  postTitleError,
  websiteError,
} from "@/lib/validate";

test("nameError: 空串/纯空白/非字符串均报昵称不能为空", () => {
  assert.equal(nameError(""), "昵称不能为空");
  assert.equal(nameError("   "), "昵称不能为空");
  assert.equal(nameError(undefined), "昵称不能为空");
  assert.equal(nameError(42), "昵称不能为空");
});

test("nameError: 边界 50 字通过、51 字报超长", () => {
  assert.equal(nameError("a".repeat(NAME_MAX)), null);
  assert.equal(nameError("a".repeat(NAME_MAX + 1)), `昵称不能超过 ${NAME_MAX} 字`);
});

test("nameError: 首尾空白先 trim 再计长", () => {
  assert.equal(nameError("  alice  "), null);
});

test("emailError: 合法邮箱通过、非法邮箱报错", () => {
  assert.equal(emailError("a@b.com"), null);
  assert.equal(emailError("a.b+tag@sub.example.org"), null);
  assert.equal(emailError("a@b"), "邮箱格式不正确");
  assert.equal(emailError("a b@c.com"), "邮箱格式不正确");
  assert.equal(emailError("not-an-email"), "邮箱格式不正确");
});

test("emailError: 空值/空串视为未填（通过）", () => {
  assert.equal(emailError(undefined), null);
  assert.equal(emailError(null), null);
  assert.equal(emailError(""), null);
  assert.equal(emailError("   "), null);
});

test("websiteError: http/https（含大写）通过、协议相对与 javascript: 拒绝", () => {  assert.equal(websiteError("http://example.com"), null);
  assert.equal(websiteError("https://example.com/path?q=1"), null);
  assert.equal(websiteError("HTTPS://EXAMPLE.COM"), null);
  assert.equal(websiteError("/x"), "网址格式不正确");
  assert.equal(websiteError("javascript:alert(1)"), "网址格式不正确");
  assert.equal(websiteError("example.com"), "网址格式不正确");
});

test("websiteError: 超过 200 字拒绝，空值通过", () => {
  const base = "https://example.com/";
  assert.equal(websiteError(base + "a".repeat(WEBSITE_MAX - base.length)), null);
  assert.equal(websiteError(base + "a".repeat(WEBSITE_MAX - base.length + 1)), "网址格式不正确");
  assert.equal(websiteError(""), null);
  assert.equal(websiteError(null), null);
  assert.equal(websiteError(123), "网址格式不正确");
});

test("mdLengthError: 非字符串报格式错，超上限报超长，等于上限通过", () => {
  assert.equal(mdLengthError(undefined, COMMENT_MD_MAX), "内容格式不正确");
  assert.equal(mdLengthError("x".repeat(COMMENT_MD_MAX), COMMENT_MD_MAX), null);
  assert.equal(mdLengthError("x".repeat(COMMENT_MD_MAX + 1), COMMENT_MD_MAX), `内容不能超过 ${COMMENT_MD_MAX} 字`);
});

test("parseVisitorFields: 合法输入 trim 后返回字段（无指纹字段）", () => {
  const parsed = parseVisitorFields({
    name: "  alice ",
    email: " a@b.com ",
    website: " https://example.com ",
    md: " hi ",
  });
  assert.deepEqual(parsed, {
    name: "alice",
    email: "a@b.com",
    website: "https://example.com",
    md: "hi",
  });
});

test("parseVisitorFields: 邮箱必填（SEC-001 整改）——缺失/空白均拒绝", () => {
  assert.equal(parseVisitorFields({ name: "a", md: "hi" }), "请填写邮箱（用于验证邮箱所有权）");
  assert.equal(parseVisitorFields({ name: "a", email: "", md: "hi" }), "请填写邮箱（用于验证邮箱所有权）");
  assert.equal(parseVisitorFields({ name: "a", email: "   ", md: "hi" }), "请填写邮箱（用于验证邮箱所有权）");
  assert.equal(parseVisitorFields({ name: "a", email: 42, md: "hi" }), "请填写邮箱（用于验证邮箱所有权）");
});

test("parseVisitorFields: 已移除指纹字段（旧客户端多余字段被忽略，不报错）", () => {
  const parsed = parseVisitorFields({ name: "a", email: "a@b.com", md: "hi", fingerprint: "abc123" });
  assert.equal(typeof parsed, "object");
  assert.ok(!("fingerprint" in (parsed as object)));
});

test("parseVisitorFields: 非对象报请求体格式错误", () => {
  assert.equal(parseVisitorFields(null), "请求体格式错误");
  assert.equal(parseVisitorFields("x"), "请求体格式错误");
});

test("parseVisitorFields: 昵称为空/超长拒绝", () => {
  assert.equal(parseVisitorFields({ name: "  ", md: "hi" }), "昵称不能为空");
  assert.equal(parseVisitorFields({ md: "hi" }), "昵称不能为空");
  assert.equal(
    parseVisitorFields({ name: "a".repeat(NAME_MAX + 1), md: "hi" }),
    `昵称不能超过 ${NAME_MAX} 字`,
  );
});

test("parseVisitorFields: 邮箱非法拒绝（必填，不再放行空邮箱）", () => {
  assert.equal(parseVisitorFields({ name: "a", email: "bad", md: "hi" }), "邮箱格式不正确");
  assert.equal(parseVisitorFields({ name: "a", email: "a@b", md: "hi" }), "邮箱格式不正确");
});

test("parseVisitorFields: website 非字符串拒绝、空串归一化为 null", () => {
  assert.equal(parseVisitorFields({ name: "a", email: "a@b.com", md: "hi", website: 123 }), "网址格式不正确");
  assert.equal(
    parseVisitorFields({ name: "a", email: "a@b.com", md: "hi", website: "javascript:alert(1)" }),
    "网址格式不正确",
  );
  const parsed = parseVisitorFields({ name: "a", email: "a@b.com", md: "hi", website: "   " });
  assert.equal(typeof parsed, "object");
  assert.equal((parsed as { website: string | null }).website, null);
});

test("parseVisitorFields: md 必填且 ≤10000", () => {
  assert.equal(parseVisitorFields({ name: "a", email: "a@b.com", md: "" }), "内容不能为空");
  assert.equal(parseVisitorFields({ name: "a", email: "a@b.com" }), "内容不能为空");
  assert.equal(
    parseVisitorFields({ name: "a", email: "a@b.com", md: "x".repeat(COMMENT_MD_MAX + 1) }),
    `内容不能超过 ${COMMENT_MD_MAX} 字`,
  );
  assert.equal(
    typeof parseVisitorFields({ name: "a", email: "a@b.com", md: "x".repeat(COMMENT_MD_MAX) }),
    "object",
  );
});

test("parseAdminCommentMd: 非对象/空/超长/合法", () => {
  assert.equal(parseAdminCommentMd(null), "请求体格式错误");
  assert.equal(parseAdminCommentMd({}), "内容不能为空");
  assert.equal(parseAdminCommentMd({ md: "  " }), "内容不能为空");
  assert.equal(parseAdminCommentMd({ md: "x".repeat(COMMENT_MD_MAX + 1) }), `内容不能超过 ${COMMENT_MD_MAX} 字`);
  assert.deepEqual(parseAdminCommentMd({ md: " 回复 " }), { md: "回复" });
});

test("parseLink: 合法输入（含空 avatar 归一化为 null）", () => {
  assert.deepEqual(parseLink({ name: " 友链 ", url: " https://a.com ", avatar: "" }), {
    name: "友链",
    url: "https://a.com",
    avatar: null,
  });
  assert.deepEqual(parseLink({ name: "友链", url: "http://a.com", avatar: "https://a.com/a.png" }), {
    name: "友链",
    url: "http://a.com",
    avatar: "https://a.com/a.png",
  });
});

test("parseLink: 名称空/超长拒绝", () => {
  assert.equal(parseLink({ name: "", url: "https://a.com" }), "名称不能为空");
  assert.equal(
    parseLink({ name: "a".repeat(LINK_NAME_MAX + 1), url: "https://a.com" }),
    `名称不能超过 ${LINK_NAME_MAX} 字`,
  );
});

test("parseLink: 无协议 url 拒绝、超长 url 拒绝", () => {
  assert.equal(parseLink({ name: "a", url: "example.com" }), "网址格式不正确");
  assert.equal(parseLink({ name: "a", url: "" }), "网址格式不正确");
  const base = "https://a.com/";
  assert.equal(
    parseLink({ name: "a", url: base + "x".repeat(LINK_URL_MAX - base.length + 1) }),
    `网址不能超过 ${LINK_URL_MAX} 字`,
  );
});

test("parseLink: avatar 非 http(s)（javascript:）拒绝、非字符串拒绝、超长拒绝", () => {
  assert.equal(
    parseLink({ name: "a", url: "https://a.com", avatar: "javascript:alert(1)" }),
    "头像链接需以 http:// 或 https:// 开头",
  );
  assert.equal(parseLink({ name: "a", url: "https://a.com", avatar: 1 }), "头像地址格式不正确");
  const base = "https://a.com/";
  assert.equal(
    parseLink({ name: "a", url: "https://a.com", avatar: base + "x".repeat(LINK_AVATAR_MAX - base.length + 1) }),
    `头像地址不能超过 ${LINK_AVATAR_MAX} 字`,
  );
});

test("parseSitePatch: 合法字段原样落 patch", () => {
  assert.deepEqual(
    parseSitePatch({
      siteName: "onePo",
      siteDesc: "x",
      linksOn: true,
      aboutOn: false,
      theme: "dark",
      smtpHost: "smtp.example.com",
      smtpPort: 587,
      smtpUser: "resend",
      smtpFrom: "from@example.com",
      notifyEmail: "to@example.com",
    }),
    {
      siteName: "onePo",
      siteDesc: "x",
      linksOn: true,
      aboutOn: false,
      theme: "dark",
      smtpHost: "smtp.example.com",
      smtpPort: 587,
      smtpUser: "resend",
      smtpFrom: "from@example.com",
      notifyEmail: "to@example.com",
    },
  );
});

test("parseSitePatch: null/原始值报错、空对象得到空 patch（数组也算 record）", () => {
  assert.equal(parseSitePatch(null), "请求体格式错误");
  assert.equal(parseSitePatch("x"), "请求体格式错误");
  assert.deepEqual(parseSitePatch({}), {});
  // isRecord 只排除 null 与非 object：数组被当作空对象处理，无字段即空 patch
  assert.deepEqual(parseSitePatch([]), {});
});

test("parseSitePatch: 非法 boolean 拒绝、合法 boolean 保留", () => {
  assert.equal(parseSitePatch({ linksOn: 1 }), "设置参数不正确");
  assert.equal(parseSitePatch({ guestbookOn: "true" }), "设置参数不正确");
  assert.deepEqual(parseSitePatch({ guestbookOn: true }), { guestbookOn: true });
});

test("parseSitePatch: theme 仅 light/dark", () => {
  assert.equal(parseSitePatch({ theme: "auto" }), "设置参数不正确");
  assert.equal(parseSitePatch({ theme: "" }), "设置参数不正确");
  assert.deepEqual(parseSitePatch({ theme: "light" }), { theme: "light" });
});

test("parseSitePatch: smtpPort 仅 465/587", () => {
  assert.deepEqual(parseSitePatch({ smtpPort: 465 }), { smtpPort: 465 });
  assert.deepEqual(parseSitePatch({ smtpPort: 587 }), { smtpPort: 587 });
  assert.equal(parseSitePatch({ smtpPort: 25 }), "SMTP 端口仅支持 465 或 587");
  assert.equal(parseSitePatch({ smtpPort: 465.5 }), "SMTP 端口仅支持 465 或 587");
  assert.equal(parseSitePatch({ smtpPort: "465" }), "SMTP 端口仅支持 465 或 587");
});

test("parseSitePatch: smtpFrom/notifyEmail 非法邮箱拒绝、空串放行", () => {
  assert.equal(parseSitePatch({ smtpFrom: "bad" }), "邮箱格式不正确");
  assert.equal(parseSitePatch({ notifyEmail: "bad" }), "邮箱格式不正确");
  assert.deepEqual(parseSitePatch({ smtpFrom: "" }), { smtpFrom: "" });
});

test("parseSitePatch: smtpUser 含 \\r\\n 拒绝（防头注入），非邮箱账号放行", () => {
  assert.equal(parseSitePatch({ smtpUser: "apikey\r\nBcc: evil@example.com" }), "SMTP 账号包含非法字符");
  assert.equal(parseSitePatch({ smtpUser: "a\nb" }), "SMTP 账号包含非法字符");
  assert.deepEqual(parseSitePatch({ smtpUser: "apikey" }), { smtpUser: "apikey" });
});

test("parseSitePatch: 字符串字段类型错/超长拒绝", () => {
  assert.equal(parseSitePatch({ siteName: 1 }), "设置参数不正确");
  assert.equal(
    parseSitePatch({ siteDesc: "x".repeat(SITE_DESC_MAX + 1) }),
    "设置参数过长",
  );
  assert.deepEqual(parseSitePatch({ siteDesc: "x".repeat(SITE_DESC_MAX) }), {
    siteDesc: "x".repeat(SITE_DESC_MAX),
  });
});

// 契约：smtpPass 是唯一允许显式 null 的字符串字段（null = 清除已存密码），
// 空串 = 不修改（见 lib/settings.ts applySitePatch）；其他字段传 null 属非法输入。
test("parseSitePatch: ownerTag 合法/超长拒绝（v10 站长标识）", () => {
  assert.deepEqual(parseSitePatch({ ownerTag: "站长" }), { ownerTag: "站长" });
  assert.equal(parseSitePatch({ ownerTag: "x".repeat(OWNER_TAG_MAX + 1) }), "设置参数过长");
});

test("parseSitePatch: smtpPass: null 透传为 null（清除密码），空串保留在 patch 中", () => {
  assert.deepEqual(parseSitePatch({ smtpPass: null }), { smtpPass: null });
  const patch = parseSitePatch({ smtpPass: "" });
  assert.equal(typeof patch, "object");
  assert.equal((patch as { smtpPass?: string | null }).smtpPass, "");
  assert.equal(parseSitePatch({ siteName: null }), "设置参数不正确");
});

// ===== 可选标题（v5） =====
test("postTitleError: 选填——空/空白/未传均通过", () => {
  assert.equal(postTitleError(undefined), null);
  assert.equal(postTitleError(null), null);
  assert.equal(postTitleError(""), null);
  assert.equal(postTitleError("   "), null);
});

test("postTitleError: 边界 80 字通过、81 字报超长（trim 后计长）", () => {
  assert.equal(postTitleError("标".repeat(POST_TITLE_MAX)), null);
  assert.equal(postTitleError(`  ${"标".repeat(POST_TITLE_MAX)}  `), null);
  assert.equal(postTitleError("标".repeat(POST_TITLE_MAX + 1)), `标题不能超过 ${POST_TITLE_MAX} 字`);
});

test("postTitleError: 非字符串与换行拒绝", () => {
  assert.equal(postTitleError(1), "标题格式不正确");
  assert.equal(postTitleError("两行\n标题"), "标题不能换行");
  assert.equal(postTitleError("两行\r标题"), "标题不能换行");
});

test("normalizePostTitle: 空白 → null，其余 trim 后返回", () => {
  assert.equal(normalizePostTitle(""), null);
  assert.equal(normalizePostTitle("   "), null);
  assert.equal(normalizePostTitle(undefined), null);
  assert.equal(normalizePostTitle(42), null);
  assert.equal(normalizePostTitle("  周末进山走了走 "), "周末进山走了走");
});
