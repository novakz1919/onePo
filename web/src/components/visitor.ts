/* 游客评论/留言字段校验（前端先做，后端兜底）：
   昵称 1-50、邮箱必填（须先验证邮箱所有权，见 email-verify-modal）、网址选填且 http/https 开头、
   内容 ≤10000（输入框 maxLength 限制）。昵称/邮箱/网址记忆在 localStorage（原型 rememberVisitor）。
   头像预览固定用本站 SVG 默认头像（SEC-003：不再实时向 gravatar.com 发请求）。 */

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function validateVisitor(name: string, email: string, website: string): string {
  if (!name.trim()) return "请填写昵称";
  if (!email.trim()) return "请填写邮箱（用于验证邮箱所有权）";
  if (!EMAIL_RE.test(email.trim())) return "邮箱格式不正确";
  if (website.trim() && !/^https?:\/\//i.test(website.trim())) return "网址需以 http:// 或 https:// 开头";
  return "";
}

export function rememberVisitor(name: string, email: string, website: string): void {
  try {
    localStorage.setItem("visitor.name", name.trim());
    localStorage.setItem("visitor.email", email.trim());
    localStorage.setItem("visitor.url", website.trim());
  } catch {
    /* ignore */
  }
}

export function loadVisitor(): { name: string; email: string; website: string } {
  try {
    return {
      name: localStorage.getItem("visitor.name") ?? "",
      email: localStorage.getItem("visitor.email") ?? "",
      website: localStorage.getItem("visitor.url") ?? "",
    };
  } catch {
    return { name: "", email: "", website: "" };
  }
}
