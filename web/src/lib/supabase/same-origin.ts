import { isHttpsRequest } from "./cookies";

export type SameOriginCheck =
  | { allowed: true }
  | {
      allowed: false;
      reason: "cross-site" | "foreign-origin" | "no-origin";
    };

/**
 * Whether a state-changing request (a POST) came from a page of this app.
 *
 * - `Sec-Fetch-Site: cross-site` or `same-site` is refused. The browser sets
 *   this header and no page can change it, so another subdomain of the
 *   company domain is refused too.
 * - An `Origin` header that is present must be this app's own origin.
 * - With no usable `Origin` (missing, or "null" as sent under a strict
 *   referrer policy), only `Sec-Fetch-Site: same-origin` is accepted.
 *
 * The app's origin comes from the Host the browser used (or the forwarded
 * host, where the web host sets one), not from request.url: NextRequest
 * reports 127.0.0.1 as "localhost". Nothing here depends on which web host
 * it is (P1-T27).
 */
export function checkSameOrigin(
  request: Pick<Request, "headers" | "url">,
): SameOriginCheck {
  const site = request.headers.get("sec-fetch-site")?.trim().toLowerCase();
  if (site === "cross-site" || site === "same-site") {
    return { allowed: false, reason: "cross-site" };
  }

  const origin = request.headers.get("origin")?.trim();
  if (!origin || origin.toLowerCase() === "null") {
    return site === "same-origin"
      ? { allowed: true }
      : { allowed: false, reason: "no-origin" };
  }

  const own = appOrigin(request);
  return own !== null && origin === own
    ? { allowed: true }
    : { allowed: false, reason: "foreign-origin" };
}

/** This app's origin as the browser sees it, e.g. "http://127.0.0.1:3000". */
export function appOrigin(request: Pick<Request, "headers" | "url">) {
  const host = firstValue(
    request.headers.get("x-forwarded-host") ?? request.headers.get("host"),
  );
  if (!host) return null;
  const scheme = isHttpsRequest(request.headers, request.url)
    ? "https"
    : "http";
  try {
    const url = new URL(`${scheme}://${host}`);
    // A Host header with a path, user or query is not a plain host.
    if (url.pathname !== "/" || url.username || url.search) return null;
    return url.origin;
  } catch {
    return null;
  }
}

function firstValue(header: string | null) {
  return header?.split(",")[0]?.trim() || null;
}
