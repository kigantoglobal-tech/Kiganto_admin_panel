/**
 * Deep links (docs/03 §2, docs/09 §3). Any page can carry:
 *
 * - `?thread=<uuid>`, optionally with `&msg=<uuid>`: open that remark chat
 *   (scrolled to the message) in the centred window;
 * - `?alert=<uuid>`: open that alert in the centred window;
 * - `?tab=<slug>`: the tab shown on the page (e.g. a brand's `billing` tab).
 *
 * Thread, message and alert ids are `uuid` in the spec. Builders keep every other
 * query parameter and the `#anchor`, and throw on a bad id or tab (a bug in the
 * caller). The parser never throws: anything malformed reads as "nothing to
 * open", so the page simply loads. Whether the person may see the record is
 * decided by RLS when the window fetches it (no-access panel, N3), not here.
 */

export const DEEP_LINK_PARAM = {
  thread: "thread",
  message: "msg",
  alert: "alert",
  tab: "tab",
} as const;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TAB = /^[a-z][a-z0-9_-]{0,39}$/;

/** A canonical, hyphenated UUID in any letter case. */
export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID.test(value);
}

/** A tab slug: lower case letters, digits, `-` and `_`, starting with a letter, at most 40 characters. */
export function isTabSlug(value: unknown): value is string {
  return typeof value === "string" && TAB.test(value);
}

/** What a deep link asks the page to open in the centred window. */
export type DeepLinkOverlay =
  | { kind: "thread"; id: string; messageId: string | null }
  | { kind: "alert"; id: string };

export interface DeepLink {
  overlay: DeepLinkOverlay | null;
  tab: string | null;
}

/**
 * Search params as a query string ("?thread=…"), an href ("/tasks/KG-1?thread=…"
 * or an absolute URL), `URLSearchParams` (also Next's `useSearchParams()`), or a
 * page's resolved `searchParams` object.
 */
export type SearchInput =
  | string
  | URLSearchParams
  | Readonly<Record<string, string | readonly string[] | undefined>>;

const BASE = "http://kiganto.invalid";

function toParams(input: SearchInput): URLSearchParams {
  if (input instanceof URLSearchParams) return input;
  if (typeof input === "string") {
    if (!input.startsWith("/") && !/^https?:\/\//i.test(input)) {
      return new URLSearchParams(input);
    }
    try {
      return new URL(input, BASE).searchParams;
    } catch {
      // A malformed href ("https://", "//[", a space in the host) has nothing to open.
      return new URLSearchParams();
    }
  }
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(input)) {
    for (const item of typeof value === "string" ? [value] : (value ?? [])) {
      params.append(key, item);
    }
  }
  return params;
}

/** The value of a parameter given exactly once; missing or repeated reads as `null`. */
function single(params: URLSearchParams, name: string): string | null {
  const values = params.getAll(name);
  return values.length === 1 ? values[0] : null;
}

function uuidOrNull(value: string | null): string | null {
  return isUuid(value) ? value.toLowerCase() : null;
}

/**
 * Reads `thread`, `msg`, `alert` and `tab`. Never throws. Rules:
 * - an href that is not a valid URL opens nothing;
 * - an id that is not a UUID, or a parameter given twice, is ignored;
 * - a link with both `thread` and `alert` is ambiguous and opens nothing;
 * - a bad `msg` drops only the message, the thread still opens;
 * - `tab` must be a slug, and one of `options.tabs` when the page passes its tabs.
 */
export function parseDeepLink(
  input: SearchInput,
  options: { tabs?: readonly string[] } = {},
): DeepLink {
  const params = toParams(input);
  const thread = uuidOrNull(single(params, DEEP_LINK_PARAM.thread));
  const alert = uuidOrNull(single(params, DEEP_LINK_PARAM.alert));
  const both =
    params.has(DEEP_LINK_PARAM.thread) && params.has(DEEP_LINK_PARAM.alert);

  let overlay: DeepLinkOverlay | null = null;
  if (!both && thread) {
    overlay = {
      kind: "thread",
      id: thread,
      messageId: uuidOrNull(single(params, DEEP_LINK_PARAM.message)),
    };
  } else if (!both && alert) {
    overlay = { kind: "alert", id: alert };
  }

  const rawTab = single(params, DEEP_LINK_PARAM.tab);
  const tab =
    isTabSlug(rawTab) && (!options.tabs || options.tabs.includes(rawTab))
      ? rawTab
      : null;

  return { overlay, tab };
}

/** Applies `edit` to the query of `href`, keeping its path, other params and hash. */
function editHref(
  href: string,
  edit: (params: URLSearchParams) => void,
): string {
  const absolute = /^https?:\/\//i.test(href);
  // A path must start with one "/": "//host" and "/\host" would point at another site.
  if (!absolute && !/^\/(?![/\\])/.test(href)) {
    throw new TypeError(
      `Expected a path starting with "/" or an http(s) URL, got "${href}"`,
    );
  }
  const url = new URL(href, BASE);
  edit(url.searchParams);
  return absolute ? url.toString() : `${url.pathname}${url.search}${url.hash}`;
}

function requireUuid(value: string, what: string): string {
  if (!isUuid(value))
    throw new TypeError(`${what} must be a UUID, got "${value}"`);
  return value.toLowerCase();
}

/** Link that opens a remark chat on `href`, e.g. `/tasks/KG-1091?thread=…&msg=…`. Replaces any `alert`. */
export function withThread(
  href: string,
  threadId: string,
  options: { messageId?: string } = {},
): string {
  const id = requireUuid(threadId, "Thread id");
  const messageId =
    options.messageId === undefined
      ? null
      : requireUuid(options.messageId, "Message id");
  return editHref(href, (params) => {
    params.delete(DEEP_LINK_PARAM.alert);
    params.delete(DEEP_LINK_PARAM.message);
    params.set(DEEP_LINK_PARAM.thread, id);
    if (messageId) params.set(DEEP_LINK_PARAM.message, messageId);
  });
}

/** Link that opens an alert on `href`, e.g. `/agency/ads?alert=…`. Replaces any `thread` and `msg`. */
export function withAlert(href: string, alertId: string): string {
  const id = requireUuid(alertId, "Alert id");
  return editHref(href, (params) => {
    params.delete(DEEP_LINK_PARAM.thread);
    params.delete(DEEP_LINK_PARAM.message);
    params.set(DEEP_LINK_PARAM.alert, id);
  });
}

/** Sets the `tab` of `href`, or removes it when `tab` is `null`. */
export function withTab(href: string, tab: string | null): string {
  if (tab !== null && !isTabSlug(tab)) {
    throw new TypeError(`Tab must be a slug, got "${tab}"`);
  }
  return editHref(href, (params) => {
    if (tab === null) params.delete(DEEP_LINK_PARAM.tab);
    else params.set(DEEP_LINK_PARAM.tab, tab);
  });
}

/** Removes `thread`, `msg` and `alert`, e.g. when the window closes, keeping everything else. */
export function withoutOverlay(href: string): string {
  return editHref(href, (params) => {
    params.delete(DEEP_LINK_PARAM.thread);
    params.delete(DEEP_LINK_PARAM.message);
    params.delete(DEEP_LINK_PARAM.alert);
  });
}
