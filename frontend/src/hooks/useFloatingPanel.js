import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import useEscapeKey from "./useEscapeKey";

/**
 * Positions a floating popup (dropdown menu, date picker, typeahead list) in a
 * document.body portal using position: fixed so parent overflow:hidden/auto
 * containers (modals, cards, drawers, tables) never clip it.
 */
export default function useFloatingPanel({
  open,
  onClose,
  preferredHeight = 260,
  minWidth = 0,
  matchWidth = false,
  gap = 5,
  fixedWidth = null,
}) {
  const triggerRef = useRef(null);
  const panelRef = useRef(null);
  const [style, setStyle] = useState({
    position: "fixed",
    top: -9999,
    left: -9999,
    visibility: "hidden",
    zIndex: "var(--z-popover)",
  });

  useEscapeKey(() => onClose?.(), Boolean(open));

  const updatePosition = useCallback(() => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const margin = 8;

    const spaceBelow = vh - rect.bottom - gap - margin;
    const spaceAbove = rect.top - gap - margin;
    const panelEl = panelRef.current;
    const measuredH = panelEl ? panelEl.scrollHeight : preferredHeight;
    const desiredH = Math.min(measuredH || preferredHeight, preferredHeight);

    const openUp = spaceBelow < Math.min(desiredH, 200) && spaceAbove > spaceBelow;
    const availH = Math.max(120, Math.floor(openUp ? spaceAbove : spaceBelow));
    const maxHeight = Math.min(preferredHeight, availH);

    const width = fixedWidth
      ? Math.min(fixedWidth, vw - margin * 2)
      : matchWidth
        ? Math.min(Math.max(rect.width, minWidth), vw - margin * 2)
        : undefined;

    const panelW = width || (panelEl ? panelEl.offsetWidth : Math.max(rect.width, minWidth)) || 220;
    let left = rect.left;
    if (left + panelW > vw - margin) {
      left = vw - margin - panelW;
    }
    if (left < margin) left = margin;

    const next = {
      position: "fixed",
      left: Math.round(left),
      zIndex: "var(--z-popover)",
      maxHeight,
      visibility: "visible",
    };

    if (openUp) {
      next.bottom = Math.round(vh - rect.top + gap);
      next.top = "auto";
    } else {
      next.top = Math.round(rect.bottom + gap);
      next.bottom = "auto";
    }

    if (fixedWidth) {
      next.width = width;
    } else if (matchWidth) {
      next.width = width;
    } else if (minWidth) {
      next.minWidth = Math.min(minWidth, vw - margin * 2);
    }

    setStyle(next);
  }, [fixedWidth, gap, matchWidth, minWidth, preferredHeight]);

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
    const raf = requestAnimationFrame(updatePosition);
    return () => cancelAnimationFrame(raf);
  }, [open, updatePosition]);

  useEffect(() => {
    if (!open) return undefined;

    function onOutside(e) {
      if (triggerRef.current?.contains(e.target)) return;
      if (panelRef.current?.contains(e.target)) return;
      onClose?.();
    }
    function onScroll(e) {
      if (panelRef.current?.contains(e.target)) return;
      updatePosition();
    }
    function onResize() {
      updatePosition();
    }

    document.addEventListener("mousedown", onOutside);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", onResize);
    return () => {
      document.removeEventListener("mousedown", onOutside);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", onResize);
    };
  }, [open, onClose, updatePosition]);

  return { triggerRef, panelRef, style, updatePosition };
}
