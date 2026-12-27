/**
 * Day and night themes (docs/09 §1): the default follows the system, a
 * sun/moon button switches it, and the choice is kept per device. The folded
 * sidebar (docs/09 §1, 56 px) is kept per device the same way.
 *
 * Both are applied before the first paint by THEME_SCRIPT, which the root
 * layout puts in <head>. It is one constant string: it reads only
 * localStorage and matchMedia, interpolates nothing, and catches every error,
 * so a Content Security Policy can allow it by its sha256 hash. Today's policy
 * cannot use hashes yet (lib/security-headers.ts says why); theme.test.ts
 * keeps the hash of this text for the day it can, and runs it in jsdom.
 */

export const THEME_STORAGE_KEY = "kos-theme";
export const SIDEBAR_STORAGE_KEY = "kos-sidebar";

export type Theme = "light" | "dark";

export const THEME_SCRIPT =
  '(function(){try{var d=document.documentElement,t=localStorage.getItem("kos-theme");if(t!=="light"&&t!=="dark"){t=window.matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light"}d.classList.toggle("dark",t==="dark");if(localStorage.getItem("kos-sidebar")==="collapsed"){d.setAttribute("data-sidebar","collapsed")}}catch(e){}})()';

function root(): HTMLElement {
  return document.documentElement;
}

/** The theme on the page now (after the script ran). */
export function currentTheme(): Theme {
  return root().classList.contains("dark") ? "dark" : "light";
}

/** The person's saved choice, or null to follow the system. */
export function storedTheme(): Theme | null {
  try {
    const value = window.localStorage.getItem(THEME_STORAGE_KEY);
    return value === "light" || value === "dark" ? value : null;
  } catch {
    return null;
  }
}

export function systemTheme(): Theme {
  try {
    return window.matchMedia("(prefers-color-scheme: dark)").matches
      ? "dark"
      : "light";
  } catch {
    return "light";
  }
}

/** Shows a theme and, when `remember` is set, keeps it for this device. */
export function applyTheme(theme: Theme, remember: boolean): void {
  root().classList.toggle("dark", theme === "dark");
  if (!remember) return;
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // Storage may be off (private mode): the switch still works for this page.
  }
}

export function isSidebarCollapsed(): boolean {
  return root().getAttribute("data-sidebar") === "collapsed";
}

export function setSidebarCollapsed(collapsed: boolean): void {
  if (collapsed) root().setAttribute("data-sidebar", "collapsed");
  else root().removeAttribute("data-sidebar");
  try {
    if (collapsed)
      window.localStorage.setItem(SIDEBAR_STORAGE_KEY, "collapsed");
    else window.localStorage.removeItem(SIDEBAR_STORAGE_KEY);
  } catch {
    // As above.
  }
}

/** Calls `onChange` when the class or data-sidebar of <html> changes. */
export function subscribeToRoot(onChange: () => void): () => void {
  const observer = new MutationObserver(onChange);
  observer.observe(root(), {
    attributes: true,
    attributeFilter: ["class", "data-sidebar"],
  });
  return () => observer.disconnect();
}
