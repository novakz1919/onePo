"use client";

import { useCallback, useEffect, useRef, useState, type ChangeEvent } from "react";
import { IconEdit, IconLinkGo, IconX } from "@/components/icons";
import { MarkdownRenderer } from "@/components/markdown-renderer";
import { ConfirmDialog, EditModal, Modal } from "@/components/modal";
import { Page404 } from "@/components/page-404";
import { toast } from "@/components/toast";
import { apiDelete, apiGet, apiPatch, apiPost, type LinkItem, type LinksData } from "@/hooks/api";
import { useAdmin } from "@/hooks/use-admin";

/* 友链页（照原型 renderLinks）：卡片网格、头像 URL/首字回退、添加/编辑/删除、编辑说明；
   游客在页面停用时渲染 404 内容（HTTP 200）。 */
export function LinksPage({ initial }: { initial: LinksData | null }) {
  const { admin } = useAdmin();
  const [data, setData] = useState<LinksData | null>(initial);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<LinkItem | null>(null);
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [avatar, setAvatar] = useState("");
  const [confirmTarget, setConfirmTarget] = useState<LinkItem | null>(null);
  const [footOpen, setFootOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const bootRef = useRef(false);
  const dataRef = useRef(data);
  const adminRef = useRef(false);

  dataRef.current = data;
  adminRef.current = admin === true;

  const isAdmin = admin === true;

  const load = useCallback(async () => {
    const base = adminRef.current ? "/api/admin" : "/api/public";
    try {
      const d = await apiGet<LinksData>(`${base}/links`);
      setData(d);
    } catch {
      /* 错误 toast 已由 api 层处理 */
    }
  }, []);

  useEffect(() => {
    if (admin === null || bootRef.current) return;
    bootRef.current = true;
    // SSR 自取失败（生产冷启动首请求）时客户端兜底重取；
    // 站长停用态走管理接口（不 404）；游客停用态公开接口 404 → data 保持 null → Page404
    if (!dataRef.current) load();
  }, [admin, isAdmin, load]);

  function openAdd() {
    setEditing(null);
    setName("");
    setUrl("");
    setAvatar("");
    setModalOpen(true);
  }

  function openEdit(l: LinkItem) {
    setEditing(l);
    setName(l.name);
    setUrl(l.url);
    setAvatar(l.avatar ?? "");
    setModalOpen(true);
  }

  async function saveLink() {
    const n = name.trim();
    const u = url.trim();
    if (!n || !u) {
      toast("请填写站点名称和网址");
      return;
    }
    if (!/^https?:\/\//i.test(u)) {
      toast("网址需以 http:// 或 https:// 开头");
      return;
    }
    setBusy(true);
    try {
      if (editing) {
        await apiPatch(`/api/admin/links/${editing.id}`, { name: n, url: u, avatar: avatar.trim() || undefined });
        toast("友链已更新");
      } else {
        await apiPost("/api/admin/links", { name: n, url: u, avatar: avatar.trim() || undefined });
        toast("友链已添加");
      }
      setModalOpen(false);
      await load();
    } catch {
      /* 错误 toast 已由 api 层处理 */
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete() {
    if (!confirmTarget) return;
    setBusy(true);
    try {
      await apiDelete(`/api/admin/links/${confirmTarget.id}`);
      toast("友链已删除");
      setConfirmTarget(null);
      await load();
    } catch {
      /* 错误 toast 已由 api 层处理 */
    } finally {
      setBusy(false);
    }
  }

  async function saveFoot(text: string) {
    try {
      await apiPatch("/api/admin/site", { linksFoot: text });
      toast("友链说明已更新");
      setFootOpen(false);
      await load();
    } catch {
      /* 错误 toast 已由 api 层处理 */
    }
  }

  if (admin !== null && !isAdmin && !data) return <Page404 />;
  if (!data) return null;

  return (
    <>
      <div className="page-head">
        <h1 className="page-title">友链</h1>
        {isAdmin && (
          <div style={{ display: "flex", gap: 8 }}>
            <button className="btn-ghost" onClick={() => setFootOpen(true)}>
              编辑说明
            </button>
            <button className="btn-primary" onClick={openAdd}>
              添加友链
            </button>
          </div>
        )}
      </div>
      <div className="links-grid">
        {data.links.map((l) => (
          <div className="link-card" key={l.id}>
            <a className="link-main" href={l.url} target="_blank" rel="nofollow noopener noreferrer">
              {l.avatar ? (
                <img className="link-avatar" src={l.avatar} alt="" loading="lazy" />
              ) : (
                <div className="link-letter">{(l.name.trim() || "?").charAt(0)}</div>
              )}
              <div className="link-info">
                <div className="link-name">{l.name}</div>
                <div className="link-desc">{l.url.replace(/^https?:\/\//, "")}</div>
              </div>
              <span className="link-go">
                <IconLinkGo />
              </span>
            </a>
            {isAdmin && (
              <>
                <button className="link-edit" onClick={() => openEdit(l)} title="编辑" aria-label="编辑友链">
                  <IconEdit />
                </button>
                <button className="link-del" onClick={() => setConfirmTarget(l)} title="删除" aria-label="删除友链">
                  <IconX />
                </button>
              </>
            )}
          </div>
        ))}
      </div>
      {data.linksFoot ? (
        <div className="links-foot md">
          <MarkdownRenderer md={data.linksFoot} />
        </div>
      ) : null}

      {modalOpen && (
        <Modal title={editing ? "编辑友链" : "添加友链"} onClose={() => setModalOpen(false)}>
          <div className="field">
            <label htmlFor="link-name">站点名称</label>
            <input
              id="link-name"
              placeholder="林间小筑"
              value={name}
              onChange={(e: ChangeEvent<HTMLInputElement>) => setName(e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="link-url">网址</label>
            <input
              id="link-url"
              type="url"
              placeholder="https://example.com"
              value={url}
              onChange={(e: ChangeEvent<HTMLInputElement>) => setUrl(e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="link-avatar">头像链接（选填，留空取站名首字）</label>
            <input
              id="link-avatar"
              placeholder="https://example.com/avatar.png"
              value={avatar}
              onChange={(e: ChangeEvent<HTMLInputElement>) => setAvatar(e.target.value)}
            />
          </div>
          <div className="modal-foot">
            <button className="btn-ghost" onClick={() => setModalOpen(false)}>
              取消
            </button>
            <button className="btn-primary" onClick={saveLink} disabled={busy}>
              {editing ? "保存" : "添加"}
            </button>
          </div>
        </Modal>
      )}

      <ConfirmDialog
        open={confirmTarget !== null}
        title="删除友链"
        text={confirmTarget ? `确定删除「${confirmTarget.name}」吗？` : ""}
        onConfirm={handleDelete}
        onClose={() => setConfirmTarget(null)}
        busy={busy}
      />
      <EditModal
        open={footOpen}
        title="编辑友链说明"
        initial={data.linksFoot}
        onSubmit={saveFoot}
        onClose={() => setFootOpen(false)}
        allowEmpty
      />
    </>
  );
}
