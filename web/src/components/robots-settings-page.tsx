"use client";

import { useCallback, useEffect, useRef, useState, type ChangeEvent } from "react";
import { LockedPage } from "@/components/locked-page";
import { toast } from "@/components/toast";
import { apiGet, apiPatch, type SiteSettings } from "@/hooks/api";
import { useAdmin } from "@/hooks/use-admin";
import { DEFAULT_ROBOTS_TXT } from "@/lib/robots";

/* 爬虫规则：自定义 robots.txt 内容（整体替换；保存即生效，空内容回退内置默认）。 */
export function RobotsSettingsPage() {
  const { admin } = useAdmin();
  const [content, setContent] = useState("");
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const bootRef = useRef(false);

  const load = useCallback(async () => {
    setLoadError(false);
    try {
      const r = await apiGet<SiteSettings>("/api/admin/site");
      setContent(r.robotsTxt);
      setDirty(false);
    } catch {
      setLoadError(true);
    }
  }, []);

  useEffect(() => {
    if (admin !== true || bootRef.current) return;
    bootRef.current = true;
    void load();
  }, [admin, load]);

  if (admin === false) {
    return <LockedPage title="登录后管理爬虫规则" text="爬虫规则仅站长可用" />;
  }
  if (loadError) {
    return (
      <>
        <div className="page-head">
          <h1 className="page-title">爬虫规则</h1>
        </div>
        <div className="set-card">
          <p className="aux" style={{ marginBottom: 12 }}>
            设置加载失败，请检查网络后重试
          </p>
          <button className="btn-primary" onClick={() => void load()}>
            重试
          </button>
        </div>
      </>
    );
  }

  async function save() {
    setSaving(true);
    try {
      const r = await apiPatch<SiteSettings>("/api/admin/site", { robotsTxt: content });
      setContent(r.robotsTxt);
      setDirty(false);
      toast("爬虫规则已保存");
    } catch {
      /* 错误 toast 已由 api 层处理 */
    } finally {
      setSaving(false);
    }
  }

  function restoreDefault() {
    setContent(DEFAULT_ROBOTS_TXT);
    setDirty(true);
  }

  return (
    <>
      <div className="page-head">
        <h1 className="page-title">爬虫规则</h1>
      </div>
      <div className={`set-savebar${dirty ? " dirty" : ""}`}>
        <span className="save-state">
          <span className="dot" />
          {dirty ? "有未保存的修改" : "全部已保存"}
        </span>
        <button className="btn-ghost" onClick={restoreDefault} disabled={saving}>
          恢复默认
        </button>
        <button className="btn-primary" onClick={save} disabled={saving}>
          {saving ? "保存中…" : "保存"}
        </button>
      </div>
      <div className="set-card">
        <div className="set-label">robots.txt 内容（整体替换；留空则使用内置默认）</div>
        <textarea
          className="mod-textarea"
          spellCheck={false}
          style={{ width: "100%", minHeight: 260, fontFamily: "var(--mono, monospace)", fontSize: 13 }}
          value={content}
          onChange={(e: ChangeEvent<HTMLTextAreaElement>) => {
            setContent(e.target.value);
            setDirty(true);
          }}
        />
        <div className="aux" style={{ marginTop: 8 }}>
          保存后 <code>/robots.txt</code> 立即生效；自定义内容若未写 Sitemap 行，将自动追加当前域名的 sitemap
          地址。默认内容：放行全站抓取，屏蔽 <code>/settings</code>、<code>/notifications</code> 与
          <code>/api/</code>。
        </div>
      </div>
    </>
  );
}
