// node:sqlite 类型垫片：仅测试使用（Node 24 原生可用），
// 本项目 @types/node 版本较旧未包含该模块声明；如后续升级 @types/node 含此模块，删除本文件即可。
declare module "node:sqlite" {
  export class DatabaseSync {
    constructor(path?: string);
    exec(sql: string): void;
    prepare(sql: string): {
      all(): unknown[];
      get(): unknown;
      run(...params: unknown[]): { changes: number };
    };
    close(): void;
  }
}
