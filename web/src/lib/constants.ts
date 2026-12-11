// 前后端共享常量（无服务端依赖，可被 client 组件安全引用）。
// 分页大小契约：前后端一致，单一真源在此；lib/http.ts 与 hooks/api.ts 仅再导出。

export const PAGE_SIZE = 10;
