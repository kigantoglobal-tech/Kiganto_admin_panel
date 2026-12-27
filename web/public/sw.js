/*
 * Kiganto OS service worker: web push only (docs/08 Web Push, docs/07 §1 PWA).
 * No fetch handler and no cache: every page and every read still goes to the
 * server, where RLS decides. The push payload from the dispatch function is
 * { title, url }: a title with no record contents and a path on this site.
 */

const FALLBACK_TITLE = "Kiganto OS";

/** A path on this site ("/x?y"), or "/" for anything else. */
function safePath(value) {
  if (typeof value !== "string" || value.length > 2048) return "/";
  if (!value.startsWith("/") || value.startsWith("//")) return "/";
  if (/[\\\u0000-\u001f\u007f]/.test(value)) return "/";
  try {
    const url = new URL(value, self.location.origin);
    if (url.origin !== self.location.origin) return "/";
    return url.pathname + url.search;
  } catch {
    return "/";
  }
}

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = {};
  }
  const title =
    typeof data.title === "string" && data.title.trim()
      ? data.title.slice(0, 120)
      : FALLBACK_TITLE;
  const url = safePath(data.url);
  event.waitUntil(
    self.registration.showNotification(title, {
      data: { url },
      icon: "/icons/icon-192.png",
      badge: "/favicon.ico",
      tag: url,
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = safePath(event.notification.data && event.notification.data.url);
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({
        type: "window",
        includeUncontrolled: true,
      });
      for (const client of windows) {
        if (new URL(client.url).origin === self.location.origin) {
          await client.focus();
          if ("navigate" in client) await client.navigate(url);
          return;
        }
      }
      await self.clients.openWindow(url);
    })(),
  );
});
