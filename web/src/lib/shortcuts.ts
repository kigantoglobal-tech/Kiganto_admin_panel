/**
 * Keyboard shortcuts of one letter (docs/09 §3): when one may fire, and the
 * switch that turns them off on this device (WCAG 2.1.4). Ctrl+K and ⌘K are not
 * among them: they need a modifier key, so nobody presses them by accident.
 */

export const SHORTCUTS_STORAGE_KEY = "kos-shortcuts";
const CHANGED = "kos-shortcuts-changed";

export function shortcutsOn(): boolean {
  try {
    return window.localStorage.getItem(SHORTCUTS_STORAGE_KEY) !== "off";
  } catch {
    return true;
  }
}

export function setShortcutsOn(on: boolean): void {
  try {
    if (on) window.localStorage.removeItem(SHORTCUTS_STORAGE_KEY);
    else window.localStorage.setItem(SHORTCUTS_STORAGE_KEY, "off");
  } catch {
    // Storage may be off (private mode): nothing to keep it in.
  }
  window.dispatchEvent(new Event(CHANGED));
}

/** For useSyncExternalStore: this tab's switch and the one of another tab. */
export function subscribeToShortcuts(onChange: () => void): () => void {
  window.addEventListener(CHANGED, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(CHANGED, onChange);
    window.removeEventListener("storage", onChange);
  };
}

const TYPING =
  'input, textarea, select, [contenteditable=""], [contenteditable="true"], [role="textbox"], [role="combobox"]';
const COVERS = '[role="dialog"], [role="alertdialog"], [role="menu"]';

/**
 * A key pressed on its own, by somebody who is not typing: no Ctrl, Alt or
 * Meta, not held down, not in a field, and not while the switch is off. Shift
 * is allowed, because "?" needs it.
 */
export function isPlainKey(event: KeyboardEvent): boolean {
  if (event.defaultPrevented || event.repeat || event.isComposing) return false;
  if (event.ctrlKey || event.metaKey || event.altKey) return false;
  const target = event.target;
  if (target instanceof Element && target.closest(TYPING)) return false;
  if (target instanceof HTMLElement && target.isContentEditable) return false;
  return shortcutsOn();
}

/** The same for a shortcut of the page: never while a window or a menu is open over it (G-15). */
export function isPageShortcut(event: KeyboardEvent): boolean {
  return isPlainKey(event) && document.querySelector(COVERS) === null;
}

/** How long after G the next key still belongs to it. */
const GO_MS = 1500;
let goUntil = 0;

/** G was pressed: the next key says where to (components/layout/Shortcuts.tsx). */
export function startGoing(event: KeyboardEvent): void {
  goUntil = event.timeStamp + GO_MS;
}

/**
 * Does this key follow G? A page with letters of its own (the Inbox: H snoozes)
 * leaves such a key alone, so G then H goes home from everywhere.
 */
export function isGoing(event: KeyboardEvent): boolean {
  return event.timeStamp < goUntil;
}

export function stopGoing(): void {
  goUntil = 0;
}

const ROW = 'tr, li, article, [role="row"]';

/**
 * The button that opens the remarks C is about (docs/03 §2): of the row the
 * focus is in, else of the page ("Remarks on this page"), else of the record
 * the page shows. Null when nothing there takes a remark.
 */
export function remarksButton(from: Element | null): HTMLElement | null {
  // The search window can be open from the first render (/?tour=1), on the server.
  if (typeof document === "undefined") return null;
  const main = document.getElementById("main");
  if (!main) return null;
  if (from && main.contains(from)) {
    for (
      let row = from.closest(ROW);
      row && main.contains(row);
      row = row.parentElement?.closest(ROW) ?? null
    ) {
      const badge = row.querySelector<HTMLElement>("[data-badge]");
      if (badge) return badge;
    }
  }
  return (
    main.querySelector<HTMLElement>("[data-page-remarks]") ??
    [...main.querySelectorAll<HTMLElement>("[data-badge]")].find(
      (badge) => !badge.closest(`${ROW}, [data-badge^="kpi"]`),
    ) ??
    null
  );
}
