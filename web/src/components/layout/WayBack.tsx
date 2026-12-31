"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useLayoutEffect, useRef } from "react";
import {
  describe,
  entryKey,
  find,
  isShown,
  keepPlaces,
  type NavigateEvent,
  navigationApi,
  noteList,
  openWindow,
  ownPlaces,
  type Place,
  placeAt,
  placeOf,
  placesOwner,
  pressedOn,
  setPlace,
  url,
} from "@/lib/places";
import { checkSession, connectionNow } from "@/lib/connection";

/** So long it waits for a page that is still loading. Whoever scrolls or types ends it at once. */
const PATIENCE = 6_000;
const LOOK = 60;
/** So often in a row nothing may move before the place counts as reached. */
const STILL = 12;

/** The entry whose place is written down now; null while a page comes in or is being put in place. */
let settled: string | null = null;
/** Back or Forward was pressed, and its page is not there yet. */
let coming = false;
let begun = false;
let lastPath: string | null = null;
/** What was pressed last on each entry, as long as Next keeps the page itself. */
const pressed = new Map<string, HTMLElement>();
/** A link back to a list was followed: its new entry gets the place of the old one. */
let wanted: Place | null = null;
/** When the copy was read that Back or Forward showed; null for a page that was just read. */
let copyFrom: number | null = null;
let looking: ReturnType<typeof setInterval> | undefined;
let lastShown: string | null = null;

/** Without the Navigation API only: when the last page came, and when its copy of before had been read. */
let arrivedAt = 0;
let readBefore: number | null = null;
const late = new Set<() => void>();

/** Tells that the page just shown is a copy after all (copyReadAt). */
export function onLateCopy(listener: () => void): () => void {
  late.add(listener);
  return () => late.delete(listener);
}

/** The next page that opens on this address stands where the person left it. */
export function wantPlaceOf(address: string): void {
  wanted = placeAt(address);
}

/**
 * When what is on the page was read, if Back or Forward brought an earlier
 * copy of it. Null: it was read just now. LiveUpdates reads such a copy again.
 */
export const copyReadAt = (): number | null => copyFrom;

/**
 * The entries of which Next still has a copy: Back shows them without a
 * connection. Reading a page again throws all the others away.
 */
let held = new Set<string>();

/** The page on the screen was read; `again`: by itself, in its place. */
export function noteRead(again = false): void {
  copyFrom = null;
  if (again) held = new Set([entryKey()]);
  if (settled !== null || begun) setPlace(entryKey(), { readAt: Date.now() });
}

const topOf = (el: Element): number => el.getBoundingClientRect().top;

/** Writes down where the person is now. */
function note(change: Partial<Place> = {}): void {
  const key = entryKey();
  if (settled !== key) return;
  const el = pressed.get(key);
  setPlace(key, {
    y: window.scrollY,
    ...(el && isShown(el) ? { top: topOf(el) } : {}),
    ...change,
  });
}

function settle(): void {
  clearInterval(looking);
  looking = undefined;
  settled = entryKey();
  note();
}

/** Puts the page where it was, and the focus on what was pressed there; again while the page still grows. */
function restore(place: Place | null): void {
  clearInterval(looking);
  const key = entryKey();
  if (!place) {
    settle();
    return;
  }
  const end = Date.now() + PATIENCE;
  let still = 0;
  let height = 0;
  let focused = false;
  const look = () => {
    const kept = pressed.get(key);
    const el =
      kept && isShown(kept) ? kept : place.from ? find(place.from) : null;
    const inPage = el?.closest("#main") ?? null;
    if (el) {
      pressed.set(key, el);
      if (!focused && openWindow() === null) {
        focused = true;
        el.focus({ preventScroll: true });
      }
    }
    // The row stays where it was in the window, also when something above it changed.
    const want = Math.max(
      0,
      inPage && el && place.top !== null
        ? window.scrollY + topOf(el) - place.top
        : place.y,
    );
    const off = Math.abs(want - window.scrollY) > 1;
    if (off) window.scrollTo({ top: want, behavior: "instant" });
    const now = document.documentElement.scrollHeight;
    const there = Math.abs(want - window.scrollY) <= 1;
    still = there && !off && now === height ? still + 1 : 0;
    height = now;
    if (still >= STILL || Date.now() > end) settle();
  };
  settled = null;
  looking = setInterval(look, LOOK);
  look();
}

/** The page of this address is on the screen. */
function arrived(shown: string): void {
  // Two Backs in a row: this page is already left again.
  if (shown !== url()) return;
  noteList();
  // An old browser cannot say which entry of the history this is: there Next's own way has to do.
  if (!navigationApi()) {
    arrivedAt = performance.now();
    readBefore = placeOf(url())?.readAt ?? null;
    copyFrom = coming ? readBefore : null;
    coming = false;
    begun = true;
    return;
  }
  const key = entryKey();
  const path = window.location.pathname;
  const before = placeOf(key);
  held.add(key);
  if (coming) {
    copyFrom = before?.readAt ?? null;
    restore(before);
  } else if (!begun) {
    const [entry] = performance.getEntriesByType(
      "navigation",
    ) as PerformanceNavigationTiming[];
    const again = entry?.type === "reload" || entry?.type === "back_forward";
    restore(again ? before : null);
  } else {
    copyFrom = null;
    pressed.delete(key);
    const back = wanted?.url === url() ? wanted : null;
    // Next leaves a new page where the old one stood if its first line is in the window, half under the top bar.
    if (!back && path !== lastPath && !window.location.hash)
      window.scrollTo({ top: 0, behavior: "instant" });
    setPlace(key, { from: null, top: null, y: 0, ...back, readAt: Date.now() });
    restore(back);
  }
  wanted = null;
  coming = false;
  begun = true;
  lastPath = path;
}

/** What Back closes before it leaves the page. A window that is in the address goes with the address. */
function windowToClose(): HTMLElement | null {
  const open =
    openWindow() ??
    [...document.querySelectorAll<HTMLElement>("[data-back-closes]")].find(
      isShown,
    ) ??
    null;
  return open?.closest("[data-in-address]") ? null : open;
}

/** As Escape does it, so a draft is kept and the focus goes back. */
function closeWindow(open: HTMLElement): void {
  open.dispatchEvent(
    new KeyboardEvent("keydown", {
      key: "Escape",
      code: "Escape",
      bubbles: true,
      cancelable: true,
    }),
  );
}

function watch(): () => void {
  let frame = 0;
  const onScroll = () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => note());
  };
  const onPress = (event: Event) => {
    const el = pressedOn(event.target);
    const key = entryKey();
    if (settled !== key) return;
    if (el) {
      pressed.set(key, el);
      note({ from: describe(el), top: topOf(el) });
    } else if (
      event.type === "focusin" &&
      event.target instanceof Element &&
      event.target.closest("#main input, #main select, #main textarea")
    ) {
      // Coming back into a field would open the keyboard of a phone: the height of the page is enough.
      pressed.delete(key);
      note({ from: null, top: null });
    }
  };
  /** The person moves the page themselves. */
  const onHands = () => {
    if (looking !== undefined) settle();
  };
  const onNavigate = (event: Event) => {
    const { navigationType, destination } = event as NavigateEvent;
    if (navigationType !== "traverse") return;
    const open = windowToClose();
    // Without a press since the last Back the browser does not let itself be stopped: onPop closes the window then.
    if (open && event.cancelable) {
      event.preventDefault();
      closeWindow(open);
      return;
    }
    // Without a copy, and without a connection or a session, the browser would throw the panel away for its own error page
    // or the sign-in: what stands here is worth more, and the ConnectionBanner says what is missing.
    if (
      event.cancelable &&
      connectionNow() !== "ok" &&
      !held.has(destination.key)
    ) {
      event.preventDefault();
      return;
    }
    // Said here and not at popstate: Next listens to that first, and may have the page on the screen already.
    clearInterval(looking);
    looking = undefined;
    settled = null;
    coming = true;
  };
  const onPop = (event: PopStateEvent) => {
    const open = windowToClose();
    if (open) closeWindow(open);
    if (!api) {
      // Next listens first, and may have the page on the screen already: then it was taken for a new one.
      if (arrivedAt < event.timeStamp) coming = url() !== lastShown;
      else if (readBefore !== null) {
        copyFrom = readBefore;
        late.forEach((listener) => listener());
      }
      return;
    }
    // The same address twice in the history: nothing on the page changes.
    const now = url();
    if (now === lastShown) requestAnimationFrame(() => coming && arrived(now));
  };
  const hands = ["wheel", "touchmove", "pointerdown", "keydown"] as const;
  const api = navigationApi();
  window.addEventListener("scroll", onScroll, { passive: true });
  document.addEventListener("click", onPress, true);
  document.addEventListener("focusin", onPress, true);
  for (const name of hands)
    window.addEventListener(name, onHands, { capture: true, passive: true });
  window.addEventListener("popstate", onPop);
  window.addEventListener("pagehide", keepPlaces);
  api?.addEventListener("navigate", onNavigate);
  return () => {
    cancelAnimationFrame(frame);
    window.removeEventListener("scroll", onScroll);
    document.removeEventListener("click", onPress, true);
    document.removeEventListener("focusin", onPress, true);
    for (const name of hands)
      window.removeEventListener(name, onHands, { capture: true });
    window.removeEventListener("popstate", onPop);
    window.removeEventListener("pagehide", keepPlaces);
    api?.removeEventListener("navigate", onNavigate);
  };
}

/**
 * Back and forward (docs/09 §2): a page that was opened before stands as it
 * was left, with the focus on the row somebody came from, also after a reload
 * and when Next has let the page go. Back closes an open window first and
 * leaves the page alone, like Escape. Part of the frame: pages do nothing.
 */
export function WayBack({ personId }: { personId: string }) {
  const search = useSearchParams().toString();
  const path = usePathname();
  const address = search ? `${path}?${search}` : path;
  const known = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (known.current !== personId) {
      // The server has just said who this is.
      known.current = personId;
      if (ownPlaces(personId)) {
        pressed.clear();
        wanted = null;
      }
    } else if (placesOwner() === null)
      // Signed out in another tab, perhaps signed in again: noted again only when that is sure.
      void checkSession().then((session) => {
        if (session === "signed-in" && placesOwner() === null) {
          ownPlaces(personId);
          noteList();
        }
      });
    lastShown = address;
    arrived(address);
  }, [address, personId]);
  useEffect(() => watch(), []);
  return null;
}
