import { dirname } from "path";
import { fileURLToPath } from "url";
import { FlatCompat } from "@eslint/eslintrc";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const compat = new FlatCompat({
  baseDirectory: __dirname,
});

const eslintConfig = [
  ...compat.extends("next/core-web-vitals", "next/typescript"),
  {
    ignores: [
      "node_modules/**",
      ".next/**",
      ".open-next/**",
      ".wrangler/**",
      ".npm-cache/**",
      ".tmp/**",
      "out/**",
      "build/**",
      "next-env.d.ts",
      "custom-worker.ts",
    ],
  },
  // Workers 运行时没有 next/image 的优化器（OpenNext 未启用图片优化），
  // 且图片均由 Worker 直接从 R2 出图并带长缓存头 —— 原生 <img> + 平台缓存是有意选择，
  // 故关闭 core-web-vitals 的 no-img-element 提示（仅 .tsx 源文件）。
  {
    files: ["src/**/*.tsx"],
    rules: {
      "@next/next/no-img-element": "off",
    },
  },
];

export default eslintConfig;
