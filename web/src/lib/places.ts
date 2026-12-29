/**
 * Where somebody was on each page they opened (docs/09 §2, "Back and
 * forward"): how far down, and on which row. Next keeps the last pages as they
 * were, but not the focus, not more than three of them, and nothing over a
 * reload. So every entry of the browser's history has its place here, and
 * WayBack puts the person back on it.
 *
 * Kept for this tab only (sessionStorage), under the id of the person whose
 * they are: anybody else's are dropped, and all are gone with the sign-out. Of
 * a pressed link only a number made from its words and address is kept, never
 * the name of a client or a person. The addresses themselves are kept, with
 * their search: they are the place.
 */

/** The link or button somebody pressed last on a page, so that it is found again. */
export interface From {
  tag: string;
  /** Made from its address; null for a button. */
  href: string | null;
  /** Made from its words; "" without any. */
  name: string;
  /** Which one of those that look the same. */
  nth: number;
}

export interface Place {
  /** Path and search, as url() writes them. */
  url: string;
  y: number;
  from: From | null;
  /** How far `from` was below the top of the window. */
  top: number | null;
  /** When what is on the page was read; null when it is read anew anyway. */
  readAt: number | null;
}

/** The part of the Navigation API used here (TypeScript 5.9 has no types for it). */
interface HistoryEntry {
  key: string;
  index: number;
  url: string | null;
}
export interface NavigateEvent extends Event {
  navigationType: "push" | "replace" | "reload" | "traverse";
  destination: { key: string };
}
interface NavigationApi extends EventTarget {
  currentEntry: HistoryEntry | null;
  entries: () => HistoryEntry[];
}

const STORAGE = "kiganto.places";
/** How many entries of the history keep their place. */
const MOST = 60;
/** What opens something for once: a list is not left with it open. */
const FOR_ONCE = [
  "alert",
  "thread",
  "msg",
  "tour",
  "add",
  "new",
  "decide",
  "joiner",
  "joiner_approval",
  "setup_request",
];

let places = new Map<string, Place>();
/** The last address of each list, by path and by path with tab. */
let lists = new Map<string, string>();
/** Whose places these are; null before somebody is known, and after a sign-out: then nothing is kept. */
let owner: string | null = null;
const listeners = new Set<() => void>();

export function navigationApi(): NavigationApi | null {
  if (typeof window === "undefined") return null;
  return (window as { navigation?: NavigationApi }).navigation ?? null;
}

/** Path and search of an address, always written the same way. */
export function plainUrl(href: string): string {
  const { pathname, searchParams } = new URL(href, window.location.origin);
  const search = searchParams.toString();
  return search ? `${pathname}?${search}` : pathname;
}
export const url = (): string => plainUrl(window.location.href);

/** This entry of the history. WayBack does nothing in a browser without the Navigation API. */
export const entryKey = (): string =>
  navigationApi()?.currentEntry?.key ?? url();

/** The page before this one in the history, if it is one of the panel. */
export function previousUrl(): string | null {
  const api = navigationApi();
  const at = api?.currentEntry?.index ?? 0;
  const before = at > 0 ? api?.entries()[at - 1]?.url : null;
  if (!before) return null;
  const { pathname } = new URL(before);
  return /^\/(login|auth|no-access)(\/|$)/.test(pathname)
    ? null
    : plainUrl(before);
}

export const placeOf = (key: string): Place | null => places.get(key) ?? null;

export function setPlace(key: string, change: Partial<Place>): Place {
  const now: Place = {
    url: url(),
    y: 0,
    from: null,
    top: null,
    readAt: null,
    ...places.get(key),
    ...change,
  };
  // The latest stands last: it is the last one to go.
  places.delete(key);
  places.set(key, now);
  for (const old of places.keys()) {
    if (places.size <= MOST) break;
    places.delete(old);
  }
  return now;
}

/** The latest place on this address, whatever entry it belongs to. */
export function placeAt(address: string): Place | null {
  return (
    [...places.values()].reverse().find((place) => place.url === address) ??
    null
  );
}

const listKey = (address: URL): string =>
  `${address.pathname}|${address.searchParams.get("tab") ?? ""}`;

/** A page was opened: from now on its list is left like this. */
export function noteList(): void {
  const address = new URL(window.location.href);
  for (const name of FOR_ONCE) address.searchParams.delete(name);
  const left = plainUrl(address.href);
  lists.set(address.pathname, left);
  lists.set(listKey(address), left);
  listeners.forEach((listener) => listener());
}

/**
 * The address of a list as it was left, with its filters, order and open row.
 * With `sameTab` only when it was left on the tab the link names.
 */
export function leftAddress(href: string, sameTab: boolean): string {
  const address = new URL(href, window.location.origin);
  const left = lists.get(sameTab ? listKey(address) : address.pathname);
  return left ?? href;
}

export function subscribeToLists(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Before the page is unloaded: a reload finds the places again. */
export function keepPlaces(): void {
  if (owner === null) return;
  try {
    sessionStorage.setItem(
      STORAGE,
      JSON.stringify({ owner, places: [...places], lists: [...lists] }),
    );
  } catch {
    // No storage: a reload starts at the top.
  }
}

export const placesOwner = (): string | null => owner;

/**
 * This person is signed in here: their places are read, also after a reload,
 * and those of anybody else are dropped. True when the places changed hands.
 */
export function ownPlaces(personId: string): boolean {
  if (owner === personId) return false;
  // Noted before anybody was known, or by somebody else.
  places = new Map();
  lists = new Map();
  owner = personId;
  try {
    const kept = JSON.parse(sessionStorage.getItem(STORAGE) ?? "null") as {
      owner: string;
      places: [string, Place][];
      lists: [string, string][];
    } | null;
    if (
      kept?.owner === personId &&
      Array.isArray(kept.places) &&
      Array.isArray(kept.lists)
    ) {
      places = new Map(kept.places);
      lists = new Map(kept.lists);
    } else sessionStorage.removeItem(STORAGE);
  } catch {
    // Unreadable, or no storage: as if there were none.
  }
  listeners.forEach((listener) => listener());
  return true;
}

/** On sign-out: a search may hold a name. */
export function forgetPlaces(): void {
  owner = null;
  places = new Map();
  lists = new Map();
  listeners.forEach((listener) => listener());
  try {
    sessionStorage.removeItem(STORAGE);
  } catch {
    // nothing to clear
  }
}

const PRESSED = "a[href], button, summary";
/** Windows, menus and docked chats stand over the page: they are no place on it. */
const OVER = '[role="dialog"], [role="alertdialog"], [role="menu"]';

export function isShown(el: Element): boolean {
  return (
    el.isConnected &&
    (el.checkVisibility?.({ visibilityProperty: true }) ?? true)
  );
}

/** The link or button of the page that this is, or stands in. */
export function pressedOn(target: EventTarget | null): HTMLElement | null {
  if (!(target instanceof Element) || target.closest(OVER)) return null;
  return target.closest<HTMLElement>(PRESSED);
}

/** A number made from words: enough to find them again, not to read them. */
function mark(words: string): string {
  let made = 5381;
  for (let at = 0; at < words.length; at += 1)
    made = (Math.imul(made, 33) ^ words.charCodeAt(at)) >>> 0;
  return `${words.length}-${made.toString(36)}`;
}

function nameOf(el: Element): string {
  const words = (el.getAttribute("aria-label") ?? el.textContent ?? "")
    .replace(/\s+/g, " ")
    .trim();
  return words && mark(words);
}
function hrefOf(el: Element): string | null {
  const href = el.getAttribute("href");
  return href && mark(href);
}

const shownOf = (tag: string): Element[] =>
  [...document.querySelectorAll(tag)].filter(
    (el) => isShown(el) && !el.closest(OVER),
  );

export function describe(el: Element): From {
  const tag = el.tagName.toLowerCase();
  const href = hrefOf(el);
  const name = nameOf(el);
  const alike = shownOf(tag).filter(
    (other) => hrefOf(other) === href && nameOf(other) === name,
  );
  return { tag, href, name, nth: Math.max(alike.indexOf(el), 0) };
}

/** The same link or button, also on a page that was built anew. */
export function find(from: From): HTMLElement | null {
  const all = shownOf(from.tag);
  const same = (el: Element) => hrefOf(el) === from.href;
  const named = (el: Element) => from.name !== "" && nameOf(el) === from.name;
  const exact = all.filter((el) => same(el) && named(el));
  const found =
    exact[from.nth] ??
    exact[0] ??
    // Its text changed (a count, a time), or its address (an open row closes with it).
    (from.href ? all.find(same) : undefined) ??
    all.find(named);
  return (found as HTMLElement | undefined) ?? null;
}

/** The window or menu on top, if one is open. */
export function openWindow(): HTMLElement | null {
  return (
    [...document.querySelectorAll<HTMLElement>(OVER)].filter(isShown).at(-1) ??
    null
  );
}
