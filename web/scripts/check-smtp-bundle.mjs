// 构建产物护栏：断言 cloudflare:sockets 走的是运行时原生 import()，
// 而不是 webpack 的 context stub。
//
// 背景：webpack 把 import(变量) 编译成 `(60580)("cloudflare:sockets")`，其中 60580 是
// 一个恒定抛 `Cannot find module '<specifier>'` 的桩函数。该错误发生在运行时（构建不报错），
// 又被 sendSiteMail 的 try/catch 吞掉，症状是「所有邮件通知静默失效」。此脚本把这类回归
// 变成构建期失败。
//
// 用法：node scripts/check-smtp-bundle.mjs [handler.mjs 路径]

import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";

const SPECIFIER = "cloudflare:sockets";
const DEFAULT_BUNDLE = ".open-next/server-functions/default/handler.mjs";

const bundlePath = resolve(process.argv[2] ?? DEFAULT_BUNDLE);

if (!existsSync(bundlePath)) {
  console.error(`[smtp-bundle] 找不到构建产物：${bundlePath}（先跑 opennextjs-cloudflare build）`);
  process.exit(1);
}

const source = readFileSync(bundlePath, "utf8");
const failures = [];

let idx = -1;
let occurrences = 0;
while ((idx = source.indexOf(SPECIFIER, idx + 1)) !== -1) {
  occurrences += 1;
  const before = source.slice(Math.max(0, idx - 120), idx);
  const after = source.slice(idx + SPECIFIER.length, idx + SPECIFIER.length + 60);

  // 反面特征：被当作参数传给某个数字模块（webpack context stub 调用形态）
  // 例：c(60580)("cloudflare:sockets")，字面量带引号，故允许结尾的引号
  if (/\d\)\s*\(\s*["'`]?$/.test(before)) {
    failures.push(`第 ${occurrences} 处被传给数字模块（context stub 调用）：…${before.slice(-60)}${SPECIFIER}${after.slice(0, 20)}`);
    continue;
  }

  // 正面特征：同一模块内存在原生动态导入调用 / 或紧随其后是 import 相关代码
  const window = source.slice(Math.max(0, idx - 2000), idx + 2000);
  if (!/import\s*\(/.test(window)) {
    failures.push(`第 ${occurrences} 处附近 4KB 内找不到原生 import( 调用`);
  }
}

if (occurrences === 0) {
  failures.push(`产物中找不到 ${SPECIFIER} 字面量——smtp 模块可能未被正确打包`);
}

// stub 桩函数特征：Cannot find module 拼接 + code="MODULE_NOT_FOUND"
if (/Cannot find module '"/.test(source) && /MODULE_NOT_FOUND/.test(source)) {
  const stubIdx = source.indexOf(`Cannot find module '"`);
  const stub = source.slice(Math.max(0, stubIdx - 200), stubIdx + 200);
  // 只在它确实和 specifier 关联时算失败（Next 自身也可能带无关的类似桩）
  if (stub.includes(SPECIFIER) || /60580/.test(stub)) {
    failures.push(`产物里仍有 MODULE_NOT_FOUND 桩函数与 ${SPECIFIER} 关联：…${stub.replace(/\s+/g, " ").slice(0, 240)}…`);
  }
}

if (failures.length > 0) {
  console.error(`[smtp-bundle] 失败（${failures.length} 项）—— 邮件通知会在运行时静默失效：`);
  for (const f of failures) console.error(`  ✘ ${f}`);
  process.exit(1);
}

console.log(`[smtp-bundle] ok：${occurrences} 处 ${SPECIFIER} 字面量，均为运行时原生导入`);
