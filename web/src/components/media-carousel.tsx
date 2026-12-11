"use client";

import { useEffect, useRef, useState } from "react";
import { openLightbox } from "@/components/lightbox";
import type { MediaItem } from "@/lib/media-group";

const DRAG_THRESHOLD = 4; // px：小于阈值视为点击，不进入拖拽
const CLICK_SUPPRESS_MS = 250; // 拖拽结束这段时间内的 click 被吞掉，避免误开灯箱
const TRACK_GAP = 8; // 与 .mc-track 的 gap 保持一致（箭头按整项宽度翻页）

/* 一组媒体横向并排（照原型 renderCarousel）：
   原比例、高度 ≤320px（CSS 控制）；鼠标/触控笔可按住拖动，触摸端不拦截、沿用原生横滑；
   多图留窥视边 + 悬停左右箭头（到头 disabled → CSS 隐藏）；图片点击开灯箱，视频用原生控件。 */
export function MediaCarousel({ items }: { items: MediaItem[] }) {
  const trackRef = useRef<HTMLDivElement>(null);
  const lastDragEnd = useRef(0);
  const [atStart, setAtStart] = useState(true);
  const [atEnd, setAtEnd] = useState(false);
  const multi = items.length > 1;

  // 箭头 disabled 与滚动位置同步（手动横滑、drag、箭头翻页都要更新）
  useEffect(() => {
    const track = trackRef.current;
    if (!track || !multi) return;
    const sync = () => {
      setAtStart(track.scrollLeft <= 2);
      setAtEnd(track.scrollLeft >= track.scrollWidth - track.clientWidth - 2);
    };
    sync();
    track.addEventListener("scroll", sync, { passive: true });
    track.addEventListener("load", sync, true);
    track.addEventListener("loadedmetadata", sync, true);
    window.addEventListener("resize", sync);
    return () => {
      track.removeEventListener("scroll", sync);
      track.removeEventListener("load", sync, true);
      track.removeEventListener("loadedmetadata", sync, true);
      window.removeEventListener("resize", sync);
    };
  }, [multi, items.length]);

  // 按住鼠标/触控笔左右拖动 + 释放吸附到最近一项
  useEffect(() => {
    const track = trackRef.current;
    if (!track || !multi) return;
    let down = false;
    let moved = false;
    let startX = 0;
    let startScroll = 0;

    const onDown = (e: PointerEvent) => {
      if (e.button !== 0 || (e.pointerType !== "mouse" && e.pointerType !== "pen")) return;
      down = true;
      moved = false;
      startX = e.clientX;
      startScroll = track.scrollLeft;
    };

    const onMove = (e: PointerEvent) => {
      if (!down) return;
      const dx = e.clientX - startX;
      if (!moved && Math.abs(dx) < DRAG_THRESHOLD) return;
      if (!moved) {
        moved = true;
        // 越过阈值才进入拖拽态：单纯点击不能因此丢掉 click（pointer-events 会改变 click 目标）
        track.classList.add("dragging");
      }
      if (e.cancelable) e.preventDefault();
      track.scrollLeft = startScroll - dx;
    };

    const snapToNearest = () => {
      const base = track.getBoundingClientRect().left;
      let best = Infinity;
      let target = track.scrollLeft;
      for (const cell of Array.from(track.children)) {
        const offset = cell.getBoundingClientRect().left - base + track.scrollLeft;
        const distance = Math.abs(offset - track.scrollLeft);
        if (distance < best) {
          best = distance;
          target = offset;
        }
      }
      track.scrollTo({ left: target, behavior: "smooth" });
    };

    const finish = () => {
      if (!down) return;
      down = false;
      track.classList.remove("dragging");
      if (moved) {
        lastDragEnd.current = Date.now();
        snapToNearest();
      }
    };

    // 捕获阶段吞掉紧随拖拽的那次 click（图片 onClick 开灯箱走冒泡，会被这里拦掉）
    const onClickCapture = (e: MouseEvent) => {
      if (Date.now() - lastDragEnd.current < CLICK_SUPPRESS_MS) {
        e.preventDefault();
        e.stopPropagation();
      }
    };

    track.addEventListener("pointerdown", onDown);
    window.addEventListener("pointermove", onMove, { passive: false });
    window.addEventListener("pointerup", finish);
    window.addEventListener("pointercancel", finish);
    window.addEventListener("blur", finish);
    track.addEventListener("click", onClickCapture, true);
    return () => {
      track.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", finish);
      window.removeEventListener("pointercancel", finish);
      window.removeEventListener("blur", finish);
      track.removeEventListener("click", onClickCapture, true);
      track.classList.remove("dragging");
    };
  }, [multi]);

  if (items.length === 0) return null;

  const step = (): number => {
    const first = trackRef.current?.firstElementChild;
    const width = first instanceof HTMLElement ? first.getBoundingClientRect().width : 0;
    return (width || 320) + TRACK_GAP;
  };

  const page = (dir: 1 | -1) => {
    trackRef.current?.scrollBy({ left: dir * step(), behavior: "smooth" });
  };

  return (
    <div className="media-carousel">
      <div ref={trackRef} className={`mc-track${multi ? " mc-multi" : ""}`}>
        {items.map((item, i) => (
          <div className="mc-item" key={`${item.src}-${i}`}>
            {item.kind === "video" ? (
              <video
                className="mc-video"
                src={item.src}
                controls
                playsInline
                preload="metadata"
                aria-label={item.alt || "视频"}
              />
            ) : (
              <img
                className="zoomable"
                src={item.src}
                alt={item.alt || "图片"}
                loading="lazy"
                decoding="async"
                draggable={false}
                role="button"
                tabIndex={0}
                onClick={() => openLightbox(item.src)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    openLightbox(item.src);
                  }
                }}
              />
            )}
          </div>
        ))}
      </div>
      {multi && (
        <>
          <button
            type="button"
            className="mc-nav prev"
            aria-label="上一张"
            disabled={atStart}
            onClick={() => page(-1)}
          >
            ‹
          </button>
          <button
            type="button"
            className="mc-nav next"
            aria-label="下一张"
            disabled={atEnd}
            onClick={() => page(1)}
          >
            ›
          </button>
        </>
      )}
    </div>
  );
}
