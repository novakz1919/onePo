import Link from "next/link";

/* 原型 page404（停用页游客直达 / 详情 404 / not-found 共用） */
export function Page404() {
  return (
    <div className="center-state">
      <div className="nf-code">404</div>
      <h2>页面不存在</h2>
      <p>该页面不存在或已被站长隐藏</p>
      <Link className="btn-primary" href="/">
        返回首页
      </Link>
    </div>
  );
}
