"use client";

import { useEffect, useRef, useState } from "react";
import { IconEdit, IconMore, IconPin, IconX } from "@/components/icons";

/* 帖子「更多」菜单（置顶/编辑/删除，结构照原型 popmenu） */
export function PostMenu({
  pinned,
  onPin,
  onEdit,
  onDelete,
}: {
  pinned: boolean;
  onPin: () => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div style={{ position: "relative", marginLeft: "auto" }} ref={ref}>
      <button
        className="more-btn"
        title="更多"
        aria-label="更多操作"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <IconMore />
      </button>
      {open && (
        <div className="popmenu" role="menu">
          <button
            role="menuitem"
            onClick={() => {
              setOpen(false);
              onPin();
            }}
          >
            <IconPin />
            {pinned ? "取消置顶" : "置顶"}
          </button>
          <button
            role="menuitem"
            onClick={() => {
              setOpen(false);
              onEdit();
            }}
          >
            <IconEdit />
            编辑
          </button>
          <button
            className="danger"
            role="menuitem"
            onClick={() => {
              setOpen(false);
              onDelete();
            }}
          >
            <IconX />
            删除
          </button>
        </div>
      )}
    </div>
  );
}
