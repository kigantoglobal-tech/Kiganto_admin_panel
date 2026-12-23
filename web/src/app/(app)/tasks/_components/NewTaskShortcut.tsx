"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/**
 * True for a plain "n" (docs/09 §3 "N new task"): no Ctrl, Meta or Alt, not
 * held down, not while typing in a field, an editable area or an open
 * dialog (the remark window), so typed input is never taken (G-15).
 */
export function isNewTaskShortcut(event: KeyboardEvent): boolean {
  if (event.defaultPrevented || event.repeat || event.isComposing) return false;
  if (event.ctrlKey || event.metaKey || event.altKey) return false;
  if (event.key !== "n" && event.key !== "N") return false;
  const target = event.target;
  if (target instanceof Element) {
    if (
      target.closest(
        'input, textarea, select, [contenteditable=""], [contenteditable="true"], [role="dialog"], [role="textbox"], [role="combobox"]',
      )
    ) {
      return false;
    }
    if (target instanceof HTMLElement && target.isContentEditable) return false;
  }
  return true;
}

/** Listens for N on /tasks and opens /tasks/new (the New task link names it with aria-keyshortcuts). */
export function NewTaskShortcut() {
  const router = useRouter();
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (!isNewTaskShortcut(event)) return;
      event.preventDefault();
      router.push("/tasks/new");
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [router]);
  return null;
}
