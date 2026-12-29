import { useEffect, useState } from "react";
import type { KeyboardEvent, PointerEvent } from "react";

const STORAGE_KEY = "moya.sidebar";
export const MIN_WIDTH = 200;
export const MAX_WIDTH = 480;
const DEFAULT_WIDTH = 266;

export function clampSidebarWidth(width: number) {
  return Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, width));
}

function readPreferences(): { width: number; collapsed: boolean } {
  try {
    const value = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null");
    if (value && typeof value.width === "number" && Number.isFinite(value.width))
      return { width: clampSidebarWidth(value.width), collapsed: value.collapsed === true };
  } catch {
    // Storage may be unavailable.
  }
  return { width: DEFAULT_WIDTH, collapsed: false };
}

export function useSidebarResize() {
  const [preferences, setPreferences] = useState(readPreferences);
  const { width, collapsed } = preferences;
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(preferences));
    } catch {
      // Keep resizing usable without storage.
    }
  }, [preferences]);

  function resize(next: number) {
    setPreferences({ width: clampSidebarWidth(next), collapsed: false });
  }

  function onPointerDown(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.focus();
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function onPointerMove(event: PointerEvent<HTMLDivElement>) {
    if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
    const left = event.currentTarget.parentElement?.getBoundingClientRect().left ?? 0;
    resize(event.clientX - left);
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const next = event.key === "Home" ? MIN_WIDTH
      : event.key === "End" ? MAX_WIDTH
      : event.key === "ArrowLeft" ? width - 10
      : event.key === "ArrowRight" ? width + 10 : null;
    if (next === null) return;
    event.preventDefault();
    resize(next);
  }

  return {
    width, collapsed, onPointerDown, onPointerMove, onKeyDown,
    toggle: () => setPreferences(previous => ({ ...previous, collapsed: !previous.collapsed })),
  };
}
