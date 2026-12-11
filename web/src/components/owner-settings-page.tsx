"use client";

import { useCallback, useEffect, useRef, useState, type ChangeEvent } from "react";
import { LockedPage } from "@/components/locked-page";
import { toast } from "@/components/toast";
import { apiGet, apiPatch, type SiteSettings } from "@/hooks/api";
import { useAdmin } from "@/hooks/use-admin";
import { useSite } from "@/hooks/use-site";
import { useTopbarHeight } from "@/hooks/use-topbar-height";

/* 站长信息设置：用户名（评论与通知署名）、站长标识 + 登录信息。
   保存条吸附在 topbar 正下方（与站点设置页同款定位）。 */
export function OwnerSettingsPage() {
  const { admin } = useAdmin();
  const { refreshSite } = useSite();
  const [settings, setSettings] = useState<SiteSettings | null>(null);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const bootRef = useRef(false);

  // 保存条吸附定位基准（与站点设置页共用 useTopbarHeight）
  useTopbarHeight();

  const loadSettings = useCallback(async () => {
    setLoadError(false);
    try {
      const r = await apiGet<SiteSettings>("/api/admin/site");
      setSettings(r);
      setDirty(false);
    } catch {
      setLoadError(true);
    }
  }, []);

  useEffect(() => {
    if (admin !== true || bootRef.current) return;
    bootRef.current = true;
    void loadSettings();
  }, [admin, loadSettings]);

  if (admin === false) {
    return <LockedPage title="登录后使用站长信息设置" text="站长信息仅站长可用" />;
  }
  if (loadError) {
    return (
      <>
        <div className="page-head">
          <h1 className="page-title">站长信息</h1>
        </div>
        <div className="set-card">
          <p className="aux" style={{ marginBottom: 12 }}>
            设置加载失败，请检查网络后重试
          </p>
          <button className="btn-primary" onClick={() => void loadSettings()}>
            重试
          </button>
        </div>
      </>
    );
  }
  if (!settings) {
    return (
      <>
        <div className="page-head">
          <h1 className="page-title">站长信息</h1>
        </div>
        <div className="aux">加载中…</div>
      </>
    );
  }

  const s = settings;
  const set = (patch: Partial<SiteSettings>) => {
    setSettings((prev) => (prev ? { ...prev, ...patch } : prev));
    setDirty(true);
  };

  async function save() {
    setSaving(true);
    try {
      const r = await apiPatch<SiteSettings>("/api/admin/site", {
        ownerName: s.ownerName,
        ownerTag: s.ownerTag,
      });
      setSettings(r);
      setDirty(false);
      refreshSite();
      toast("站长信息已保存");
    } catch {
      /* 错误 toast 已由 api 层处理 */
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <div className="page-head">
        <h1 className="page-title">站长信息</h1>
      </div>
      <div className={`set-savebar${dirty ? " dirty" : ""}`}>
        <span className="save-state">
          <span className="dot" />
          {dirty ? "有未保存的修改" : "全部已保存"}
        </span>
        <button className="btn-primary" onClick={save} disabled={saving}>
          {saving ? "保存中…" : "保存"}
        </button>
      </div>
      <div className="set-card">
        <div className="set-label">站长信息设置</div>
        <div className="field">
          <label htmlFor="set-owner-name">用户名（用于评论与通知中的署名）</label>
          <input
            id="set-owner-name"
            placeholder="站长"
            value={s.ownerName}
            onChange={(e: ChangeEvent<HTMLInputElement>) => set({ ownerName: e.target.value })}
          />
        </div>
        <div className="field">
          <label htmlFor="set-owner-tag">站长标识（站长的评论与回复在名称后显示这个文字）</label>
          <input
            id="set-owner-tag"
            placeholder="站长"
            value={s.ownerTag}
            onChange={(e: ChangeEvent<HTMLInputElement>) => set({ ownerTag: e.target.value })}
          />
        </div>
      </div>
      <div className="set-card">
        <div className="set-label">登录信息</div>
        <div className="set-row">
          <span>登录状态</span>
          <span className="aux">已通过 Cloudflare Access 登录（站长身份）</span>
        </div>
        <div className="aux" style={{ marginTop: 8 }}>
          登录与退出由 Cloudflare Access 管理；如需切换账号或退出，请到 Access 的登录页操作后重新进入本站。
        </div>
      </div>
    </>
  );
}
