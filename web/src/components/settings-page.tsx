"use client";

import { useCallback, useEffect, useRef, useState, type ChangeEvent } from "react";
import { LockedPage } from "@/components/locked-page";
import { toast } from "@/components/toast";
import { compressImage, faviconPng } from "@/components/image-utils";
import { useAdmin } from "@/hooks/use-admin";
import { useSite } from "@/hooks/use-site";
import { apiDelete, apiForm, apiGet, apiPatch, type SiteSettings } from "@/hooks/api";

/* 站点设置（照原型 renderSettings）：logo 上传/移除/预览（PNG）、站名、站长用户名、
   站点描述、页面开关×3、站点默认主题、邮箱通知（SMTP）；游客显示锁定页。
   保存条吸附在 topbar 正下方（topbar 高度实测写入 --topbar-h），整页滚动时都可随时保存。 */
export function SettingsPage() {
  const { admin } = useAdmin();
  const { refreshSite } = useSite();
  const [settings, setSettings] = useState<SiteSettings | null>(null);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [logoBusy, setLogoBusy] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [passBusy, setPassBusy] = useState(false);
  const logoRef = useRef<HTMLInputElement>(null);
  const bootRef = useRef(false);

  // 吸附保存条的定位基准：实测顶栏高度写入 CSS 变量（不硬编码猜测），resize 与顶栏尺寸变化时重测
  useEffect(() => {
    const header = document.querySelector<HTMLElement>("header.topbar");
    const sync = () => {
      document.documentElement.style.setProperty("--topbar-h", `${header?.offsetHeight ?? 0}px`);
    };
    sync();
    window.addEventListener("resize", sync);
    const ro = header && typeof ResizeObserver !== "undefined" ? new ResizeObserver(sync) : null;
    if (header && ro) ro.observe(header);
    return () => {
      window.removeEventListener("resize", sync);
      ro?.disconnect();
      document.documentElement.style.removeProperty("--topbar-h");
    };
  }, []);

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
    return <LockedPage title="登录后使用站点设置" text="站点设置仅站长可用" />;
  }
  if (loadError) {
    return (
      <>
        <div className="page-head">
          <h1 className="page-title">站点设置</h1>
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
          <h1 className="page-title">站点设置</h1>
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
  /** 服务端已落库的字段（logo）：只同步本地，不算「未保存的修改」 */
  const apply = (patch: Partial<SiteSettings>) => setSettings((prev) => (prev ? { ...prev, ...patch } : prev));

  async function save() {
    setSaving(true);
    try {
      const r = await apiPatch<SiteSettings>("/api/admin/site", {
        siteName: s.siteName,
        siteDesc: s.siteDesc,
        ownerName: s.ownerName,
        ownerTag: s.ownerTag,
        linksOn: s.linksOn,
        guestbookOn: s.guestbookOn,
        aboutOn: s.aboutOn,
        theme: s.theme,
        notifyEmail: s.notifyEmail,
        smtpHost: s.smtpHost,
        smtpPort: s.smtpPort,
        smtpUser: s.smtpUser,
        smtpFrom: s.smtpFrom,
        smtpPass: s.smtpPass,
      });
      setSettings(r);
      setDirty(false);
      refreshSite();
      toast("设置已保存");
    } catch {
      /* 错误 toast 已由 api 层处理 */
    } finally {
      setSaving(false);
    }
  }

  async function uploadLogo(e: ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    setLogoBusy(true);
    try {
      const blob = await compressImage(f, { png: true });
      const fav = await faviconPng(f); // 64×64 方形 PNG：ICO 目录尺寸必须与内嵌图一致
      const fd = new FormData();
      fd.append("logo", blob, "logo.png");
      fd.append("favicon", fav, "favicon.png");
      const r = await apiForm<{ logoUrl: string }>("/api/admin/site/logo", fd);
      apply({ logoUrl: r.logoUrl });
      refreshSite();
      toast("Logo 已更新");
    } catch {
      /* 错误 toast 已由 api 层处理 */
    } finally {
      setLogoBusy(false);
    }
  }

  async function removeLogo() {
    setLogoBusy(true);
    try {
      await apiDelete("/api/admin/site/logo");
      apply({ logoUrl: null });
      refreshSite();
      toast("Logo 已移除");
    } catch {
      /* 错误 toast 已由 api 层处理 */
    } finally {
      setLogoBusy(false);
    }
  }

  async function clearPass() {
    if (passBusy) return;
    setPassBusy(true);
    try {
      const r = await apiPatch<SiteSettings>("/api/admin/site", { smtpPass: null });
      // 只改密码字段：整体替换会把其它字段尚未保存的编辑静默回滚
      apply({ smtpPass: r.smtpPass });
      refreshSite();
      toast("已清除保存的密码");
    } catch {
      /* 错误 toast 已由 api 层处理 */
    } finally {
      setPassBusy(false);
    }
  }

  const mark = s.siteName.trim() ? s.siteName.trim()[0] : "@";

  return (
    <>
      <div className="page-head">
        <h1 className="page-title">站点设置</h1>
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
        <div className="set-label">外观</div>
        <div className="logo-row">
          <div className="logo-preview">
            {s.logoUrl ? <img src={s.logoUrl} alt="" /> : mark}
          </div>
          <button className="btn-ghost" onClick={() => logoRef.current?.click()} disabled={logoBusy}>
            上传 Logo
          </button>
          {s.logoUrl && (
            <button className="btn-ghost" onClick={removeLogo} disabled={logoBusy}>
              移除
            </button>
          )}
        </div>
        <div className="field">
          <label htmlFor="set-site-name">站点名称（留空则顶栏只显示 @ 图标）</label>
          <input
            id="set-site-name"
            placeholder="例如：微言"
            value={s.siteName}
            onChange={(e: ChangeEvent<HTMLInputElement>) => set({ siteName: e.target.value })}
          />
        </div>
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
        <div className="field">
          <label htmlFor="set-site-desc">站点描述（仅用于 &lt;meta name=&quot;description&quot;&gt;，页面不展示）</label>
          <input
            id="set-site-desc"
            placeholder="一句话描述你的站点"
            value={s.siteDesc}
            onChange={(e: ChangeEvent<HTMLInputElement>) => set({ siteDesc: e.target.value })}
          />
        </div>
      </div>
      <div className="set-card">
        <div className="set-label">页面开关</div>
        <div className="set-row">
          <span>友链</span>
          <button
            className={`toggle ${s.linksOn ? "on" : ""}`}
            aria-label="友链页面开关"
            aria-pressed={s.linksOn}
            onClick={() => set({ linksOn: !s.linksOn })}
          />
        </div>
        <div className="set-row">
          <span>留言板</span>
          <button
            className={`toggle ${s.guestbookOn ? "on" : ""}`}
            aria-label="留言板页面开关"
            aria-pressed={s.guestbookOn}
            onClick={() => set({ guestbookOn: !s.guestbookOn })}
          />
        </div>
        <div className="set-row">
          <span>关于</span>
          <button
            className={`toggle ${s.aboutOn ? "on" : ""}`}
            aria-label="关于页面开关"
            aria-pressed={s.aboutOn}
            onClick={() => set({ aboutOn: !s.aboutOn })}
          />
        </div>
        <div className="aux" style={{ marginTop: 8 }}>
          停用后游客导航不可见，直接访问显示 404
        </div>
      </div>
      <div className="set-card">
        <div className="set-label">站点默认主题</div>
        <div className="aux" style={{ marginBottom: 8 }}>
          未在本地切换过主题的访客默认使用该主题；访客在前台切换后以浏览器记录为准
        </div>
        <div className="seg">
          <button className={s.theme === "light" ? "on" : ""} aria-pressed={s.theme === "light"} onClick={() => set({ theme: "light" })}>
            浅色
          </button>
          <button className={s.theme === "dark" ? "on" : ""} aria-pressed={s.theme === "dark"} onClick={() => set({ theme: "dark" })}>
            深色
          </button>
        </div>
      </div>
      <div className="set-card">
        <div className="set-label">邮箱通知</div>
        <div className="field">
          <label htmlFor="set-notify-email">站长收件邮箱（新留言/评论/回复通知发到这里）</label>
          <input
            id="set-notify-email"
            type="email"
            placeholder="me@example.com"
            value={s.notifyEmail}
            onChange={(e: ChangeEvent<HTMLInputElement>) => set({ notifyEmail: e.target.value })}
          />
        </div>
        <div className="field">
          <label htmlFor="set-smtp-host">SMTP 服务器</label>
          <input
            id="set-smtp-host"
            placeholder="smtp.qq.com"
            value={s.smtpHost}
            onChange={(e: ChangeEvent<HTMLInputElement>) => set({ smtpHost: e.target.value })}
          />
        </div>
        <div className="field">
          <label htmlFor="set-smtp-port">SMTP 端口（465 隐式 TLS / 587 STARTTLS）</label>
          <input
            id="set-smtp-port"
            type="number"
            min={1}
            max={65535}
            value={s.smtpPort}
            onChange={(e: ChangeEvent<HTMLInputElement>) => {
              const n = Number.parseInt(e.target.value, 10);
              set({ smtpPort: Number.isFinite(n) ? n : 465 });
            }}
          />
        </div>
        <div className="field">
          <label htmlFor="set-smtp-user">SMTP 账号（登录名）</label>
          <input
            id="set-smtp-user"
            placeholder="you@example.com"
            value={s.smtpUser}
            onChange={(e: ChangeEvent<HTMLInputElement>) => set({ smtpUser: e.target.value })}
          />
        </div>
        <div className="field">
          <label htmlFor="set-smtp-from">发件地址（可选；留空则用 SMTP 账号）</label>
          <input
            id="set-smtp-from"
            placeholder="如 Resend：noreply@yourdomain.com"
            value={s.smtpFrom}
            onChange={(e: ChangeEvent<HTMLInputElement>) => set({ smtpFrom: e.target.value })}
          />
        </div>
        <div className="field">
          <label htmlFor="set-smtp-pass">SMTP 密码 / 授权码（不回显；留空表示不修改）</label>
          <div style={{ display: "flex", gap: 8 }}>
            <input
              id="set-smtp-pass"
              type="password"
              placeholder="已保存，留空不修改"
              style={{ flex: 1, minWidth: 0 }}
              value={s.smtpPass}
              autoComplete="new-password"
              onChange={(e: ChangeEvent<HTMLInputElement>) => set({ smtpPass: e.target.value })}
            />
            <button
              className="btn-ghost"
              style={{ flex: "none" }}
              disabled={passBusy || saving}
              onClick={() => void clearPass()}
            >
              {passBusy ? "清除中…" : "清除已保存密码"}
            </button>
          </div>
        </div>
        <div className="aux">
          支持 QQ/163/Gmail 等 SMTP（用「授权码」）；Resend 等服务的账号与发件地址不同，分别填写账号和发件地址即可。
        </div>
      </div>
      <input ref={logoRef} type="file" accept="image/*" className="hidden" onChange={uploadLogo} />
    </>
  );
}
