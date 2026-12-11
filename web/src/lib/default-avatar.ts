// 默认头像（本站 SVG，不请求 Gravatar）：
//  - 评论/留言表单的头像预览直接用 public/default-avatar.svg；
//  - /avatar/<不透明 id> 反代在查不到人/上游失败时回退同一张图。
// 两份内容必须一致（lib/default-avatar.test.ts 用 fs 读 public 文件比对，防止改一处漏一处）。

export const DEFAULT_AVATAR_PATH = "/default-avatar.svg";

export const DEFAULT_AVATAR_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="64" height="64" role="img" aria-label="默认头像">
  <defs>
    <clipPath id="c">
      <circle cx="32" cy="32" r="32"/>
    </clipPath>
  </defs>
  <g clip-path="url(#c)">
    <circle cx="32" cy="32" r="32" fill="#e5e7eb"/>
    <circle cx="32" cy="25" r="11" fill="#9ca3af"/>
    <path d="M32 39c-11.6 0-19 6.9-19 15.4V64h38v-9.6C51 45.9 43.6 39 32 39z" fill="#9ca3af"/>
  </g>
</svg>
`;
