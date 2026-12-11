// 数据库行形状与 API 实体形状（前后端共享契约）。
// 时间列在库里是 unix 毫秒整数；API 输出统一 ISO 8601 字符串（见 lib/json.ts）。

export interface PostRow {
  id: number;
  /** 可选标题：NULL = 无标题（时间线展示全文） */
  title: string | null;
  md: string;
  pinned: number;
  deleted_at: number | null;
  created_at: number;
  updated_at: number;
}

export interface CommentRow {
  id: number;
  post_id: number;
  parent_id: number | null;
  /** 直接回复目标评论 id（parent_id 为顶级评论；此列为实际点击「回复」的评论，用于引用标签） */
  reply_to_id: number | null;
  name: string;
  email_hash: string;
  /** 邮箱密文（AES-GCM，`v1.…`；SEC-006）：仅服务端解密后用于邮件通知，任何 API 响应都不下发 */
  email_enc: string | null;
  /** 历史明文邮箱（仅存量行；Cron 分批加密后置空） */
  email_plain: string | null;
  /** 不透明头像 id（随机 16 字节 hex）：公开侧只出现它，邮箱哈希不下发（SEC-003） */
  avatar_id: string | null;
  /** 游客归组键：恒为邮箱哈希（历史数据可能为浏览器指纹；仅服务端） */
  visitor_key: string | null;
  website: string | null;
  md: string;
  is_admin: number;
  approved: number;
  deleted_at: number | null;
  created_at: number;
}

export interface MessageRow {
  id: number;
  name: string;
  email_hash: string;
  /** 邮箱密文（AES-GCM，`v1.…`；SEC-006）：仅服务端解密后用于邮件通知，任何 API 响应都不下发 */
  email_enc: string | null;
  /** 历史明文邮箱（仅存量行；Cron 分批加密后置空） */
  email_plain: string | null;
  /** 不透明头像 id（随机 16 字节 hex）：公开侧只出现它，邮箱哈希不下发（SEC-003） */
  avatar_id: string | null;
  /** 游客归组键：恒为邮箱哈希（历史数据可能为浏览器指纹；仅服务端） */
  visitor_key: string | null;
  website: string | null;
  md: string;
  parent_id: number | null;
  /** 直接回复目标留言 id（parent_id 为顶级留言；此列为实际点击「回复」的留言，用于引用标签与通知） */
  reply_to_id: number | null;
  is_admin: number;
  approved: number;
  deleted_at: number | null;
  created_at: number;
}

export interface NotificationRow {
  id: number;
  type: string;
  post_id: number;
  actor_name: string | null;
  snippet: string | null;
  /** 游客归组键（点赞为 NULL）：未审核标识判定用 */
  visitor_key: string | null;
  unread: number;
  created_at: number;
}

export interface LinkRow {
  id: number;
  name: string;
  url: string;
  avatar: string | null;
  sort: number;
  created_at: number;
}

export interface Post {
  id: number;
  /** 可选标题：空串 = 无标题（时间线展示全文） */
  title: string;
  md: string;
  pinned: boolean;
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
  images: string[];
  likes: number;
  comments: number;
  liked: boolean;
}

export interface Comment {
  id: number;
  postId: number;
  parentId: number | null;
  /** 直接回复目标评论 id（「回复 #N.M」标签引用） */
  replyToId: number | null;
  name: string;
  avatarUrl: string;
  website: string | null;
  md: string;
  isAdmin: boolean;
  approved: boolean;
  deletedAt: string | null;
  createdAt: string;
  replies: Comment[];
}

export interface Message {
  id: number;
  name: string;
  avatarUrl: string;
  website: string | null;
  md: string;
  parentId: number | null;
  /** 直接回复目标留言 id（「回复 #N.M」标签引用） */
  replyToId: number | null;
  isAdmin: boolean;
  approved: boolean;
  deletedAt: string | null;
  createdAt: string;
  /** 站长回复（平铺在留言下） */
  replies: Message[];
}

export type NotificationType = "comment" | "reply" | "like" | "message";

export interface Notification {
  id: number;
  type: NotificationType;
  postId: number;
  actorName: string | null;
  snippet: string | null;
  unread: boolean;
  createdAt: string;
  /** 未审核标识：该游客名下尚无任何已审核通过（且未删除）的内容时为 true */
  pending: boolean;
}

/** 评论管理子页条目（评论/留言/回复统一视图；邮箱只落密文列，不下发也不展示明文） */
export interface ModerationItem {
  id: number;
  source: "comment" | "message";
  postId: number | null;
  postTitle: string | null;
  name: string;
  /** 游客归组键展示：邮箱哈希（前 8 位）或历史指纹 */
  visitorKey: string | null;
  md: string;
  isReply: boolean;
  replyToName: string | null;
  isAdmin: boolean;
  approved: boolean;
  deleted: boolean;
  createdAt: string;
  /** 未审核徽标：该条目未审核且该游客名下无任何已通过条目 */
  pendingBadge: boolean;
}

export interface Link {
  id: number;
  name: string;
  url: string;
  avatar: string | null;
}

export interface SiteSettings {
  siteName: string;
  siteDesc: string;
  ownerName: string;
  /** 站长标识：站长评论/回复在名称后显示这个文字（设置页可改） */
  ownerTag: string;
  linksOn: boolean;
  guestbookOn: boolean;
  aboutOn: boolean;
  aboutMd: string;
  linksFoot: string;
  guestbookIntro: string;
  logoUrl: string | null;
  logoVersion: number;
  /** 站点默认主题（游客未在本地切换时生效） */
  theme: "light" | "dark";
  /** 邮箱通知配置（SMTP；smtpPass 恒为空——管理 GET 不回显，PATCH 留空不修改） */
  smtpHost: string;
  smtpPort: number;
  smtpUser: string;
  /** 发件地址（From）；空 = 使用 smtpUser。Resend/SES 等服务商账号与发件地址不同时填写 */
  smtpFrom: string;
  smtpPass: string;
  notifyEmail: string;
  /** robots.txt 自定义内容（空 = 用内置默认） */
  robotsTxt: string;
}

export interface Paged<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}
