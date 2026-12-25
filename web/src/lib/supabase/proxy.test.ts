// @vitest-environment node
import { unstable_doesMiddlewareMatch } from "next/experimental/testing/server";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { config } from "@/proxy";

const ORIGIN = "http://127.0.0.1:3000";

function request(path: string, method = "GET") {
  return new NextRequest(new URL(path, ORIGIN), { method });
}

/**
 * Path and query of the redirect. NextRequest reports 127.0.0.1 as
 * localhost; at run time Next.js turns a same-host Location into a relative
 * one, so only the path and query reach the browser.
 */
function redirectedTo(response: Response) {
  const location = response.headers.get("location");
  if (!location) return null;
  const url = new URL(location);
  return `${url.pathname}${url.search}`;
}

async function loadUpdateSession() {
  // Fresh module each time, so the one-time "not set up" warning is testable.
  vi.resetModules();
  return (await import("./proxy")).updateSession;
}

beforeEach(() => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
  // No host signals unless a test sets one: a local run (lib/hosting.ts).
  for (const name of [
    "VERCEL",
    "VERCEL_ENV",
    "NETLIFY",
    "CONTEXT",
    "SITE_ID",
  ]) {
    vi.stubEnv(name, "");
  }
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe.each([
  {
    label: "Supabase settings missing",
    url: undefined,
    key: undefined,
  },
  {
    // No auth cookie, so getClaims answers without calling Supabase.
    label: "Supabase settings present, no session cookie",
    url: "http://127.0.0.1:54321",
    key: "sb_publishable_test-only-value",
  },
])("updateSession ($label)", ({ url, key }) => {
  beforeEach(() => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", url);
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", key);
  });

  it("redirects a signed-out / to /login", async () => {
    const updateSession = await loadUpdateSession();
    const response = await updateSession(request("/"));
    expect(response.status).toBe(307);
    expect(redirectedTo(response)).toBe("/login");
    expect(response.headers.get("cache-control")).toBe("private, no-store");
  });

  it("keeps a deep link in next", async () => {
    const updateSession = await loadUpdateSession();
    const response = await updateSession(
      request("/brands/demo-foods?thread=42"),
    );
    expect(redirectedTo(response)).toBe(
      "/login?next=%2Fbrands%2Fdemo-foods%3Fthread%3D42",
    );
  });

  it.each([
    ["GET", "/login"],
    ["GET", "/login?error=missing_code"],
    ["GET", "/auth/callback?code=abc"],
    ["POST", "/auth/signout"],
  ])("lets %s %s through", async (method, path) => {
    const updateSession = await loadUpdateSession();
    const response = await updateSession(request(path, method));
    expect(redirectedTo(response)).toBeNull();
    expect(response.headers.get("x-middleware-next")).toBe("1");
  });
});

describe("updateSession when the settings are missing", () => {
  it("warns once with the names to set", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", undefined);
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", undefined);
    const updateSession = await loadUpdateSession();
    await updateSession(request("/"));
    await updateSession(request("/inbox"));
    expect(console.warn).toHaveBeenCalledTimes(1);
    expect(vi.mocked(console.warn).mock.calls[0]?.[0]).toMatch(
      /NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY are not set/,
    );
  });
});

describe("updateSession and the test sign-in (/login/test)", () => {
  // A local Supabase, so that each refusal below is the setting's or the
  // host's own.
  beforeEach(() => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:54321");
    vi.stubEnv(
      "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
      "sb_publishable_test-only-value",
    );
  });

  // The page checks the setting too, but with Cache Components its
  // request-time check runs after the shell, and a 200, have been sent. The
  // proxy answers first.
  it.each([
    ["unset", undefined, {}],
    ["off", "off", {}],
    ["on in Vercel production", "on", { VERCEL_ENV: "production" }],
    ["on in Vercel preview", "on", { VERCEL_ENV: "preview" }],
    ["on in a Netlify function", "on", { SITE_ID: "x" }],
    ["on in a Netlify build", "on", { NETLIFY: "true", CONTEXT: "production" }],
    [
      "on on a host we do not know (M-1)",
      "on",
      { NEXT_PUBLIC_SUPABASE_URL: "https://abcdefghijklmnopqrst.supabase.co" },
    ],
  ])(
    "is a 404 before the page starts when the setting is %s",
    async (_label, setting, host) => {
      vi.stubEnv("KIGANTO_TEST_SIGN_IN", setting);
      for (const [name, value] of Object.entries(host ?? {})) {
        vi.stubEnv(name, value);
      }
      const updateSession = await loadUpdateSession();
      for (const path of [
        "/login/test",
        "/login/test?next=%2Finbox",
        "/login/test/anything",
      ]) {
        const response = await updateSession(request(path));
        expect(response.status).toBe(404);
        expect(response.headers.get("x-middleware-next")).toBeNull();
        expect(response.headers.get("x-middleware-rewrite")).toBeNull();
        expect(response.headers.get("cache-control")).toBe("private, no-store");
        expect(await response.text()).not.toMatch(/test sign-in|password/i);
      }
      const post = await updateSession(request("/login/test", "POST"));
      expect(post.status).toBe(404);
    },
  );

  it("lets /login/test through where it is on: a local run", async () => {
    vi.stubEnv("KIGANTO_TEST_SIGN_IN", "on");
    const updateSession = await loadUpdateSession();
    const response = await updateSession(request("/login/test"));
    expect(response.status).toBe(200);
    expect(response.headers.get("x-middleware-next")).toBe("1");
  });

  it.each(["/login", "/login/tests", "/auth/callback?code=abc"])(
    "leaves %s alone where it is off",
    async (path) => {
      vi.stubEnv("KIGANTO_TEST_SIGN_IN", undefined);
      const updateSession = await loadUpdateSession();
      const response = await updateSession(request(path));
      expect(response.headers.get("x-middleware-next")).toBe("1");
    },
  );
});

describe("updateSession cookie flags", () => {
  // A session cookie that holds JSON but no session, encoded the way
  // @supabase/ssr writes it: getClaims clears it without calling Supabase,
  // which shows the options the cookie is written with. A real session is
  // written with the same options.
  const brokenSession = {
    cookie: `sb-127-auth-token=base64-${Buffer.from('{"not":"a session"}').toString("base64url")}`,
  };

  beforeEach(() => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:54321");
    vi.stubEnv(
      "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
      "sb_publishable_test-only-value",
    );
    vi.stubEnv("VERCEL", "");
  });

  async function clearedCookie(url: string, headers: Record<string, string>) {
    const updateSession = await loadUpdateSession();
    const response = await updateSession(
      new NextRequest(url, { headers: { ...brokenSession, ...headers } }),
    );
    expect(redirectedTo(response)).toBe("/login?next=%2Finbox");
    const cookie = response.headers
      .getSetCookie()
      .find((line) => line.startsWith("sb-127-auth-token="));
    expect(cookie).toBeDefined();
    return cookie ?? "";
  }

  it("writes Secure cookies on https", async () => {
    const cookie = await clearedCookie("https://os.example.test/inbox", {});
    expect(cookie).toMatch(/; Secure/i);
    expect(cookie).toMatch(/; SameSite=lax/i);
    expect(cookie).toMatch(/; Path=\//);
    expect(cookie).not.toMatch(/HttpOnly/i);
  });

  it("writes Secure cookies behind Vercel (X-Forwarded-Proto: https)", async () => {
    const cookie = await clearedCookie("http://localhost:3000/inbox", {
      "x-forwarded-proto": "https",
    });
    expect(cookie).toMatch(/; Secure/i);
  });

  it.each([
    ["POST", "/auth/signout"],
    ["GET", "/auth/callback?code=abc"],
    ["GET", "/login"],
  ])(
    "leaves the cookies alone on %s %s (the handler or page owns them)",
    async (method, path) => {
      const updateSession = await loadUpdateSession();
      const response = await updateSession(
        new NextRequest(new URL(path, ORIGIN), {
          method,
          headers: brokenSession,
        }),
      );
      expect(response.headers.get("x-middleware-next")).toBe("1");
      expect(response.headers.getSetCookie()).toEqual([]);
    },
  );

  it("writes Secure cookies on Vercel whatever X-Forwarded-Proto says (P1-T23)", async () => {
    vi.stubEnv("VERCEL", "1");
    const cookie = await clearedCookie(`${ORIGIN}/inbox`, {
      "x-forwarded-proto": "http",
    });
    expect(cookie).toMatch(/; Secure/i);
  });

  it("writes Secure cookies on Netlify whatever X-Forwarded-Proto says (P1-T27)", async () => {
    vi.stubEnv("SITE_ID", "00000000-0000-4000-8000-000000000000");
    const cookie = await clearedCookie(`${ORIGIN}/inbox`, {
      "x-forwarded-proto": "http",
    });
    expect(cookie).toMatch(/; Secure/i);
  });

  it("leaves Secure off on local http", async () => {
    const cookie = await clearedCookie(`${ORIGIN}/inbox`, {
      "x-forwarded-proto": "http",
    });
    expect(cookie).not.toMatch(/Secure/i);
    expect(cookie).toMatch(/; SameSite=lax/i);
    expect(cookie).toMatch(/; Path=\//);
  });
});

describe("proxy matcher", () => {
  const matches = (url: string) =>
    unstable_doesMiddlewareMatch({ config, url });

  it.each([
    "/",
    "/login",
    "/inbox",
    "/brands/demo-foods",
    "/auth/callback",
    "/auth/signout",
    // Image names below the top level are pages, not public/ files.
    "/brands/acme.png",
    "/brands/x.png?thread=1",
    "/x/y.svg",
    "/people/a.jpg",
    "/kpis/roas.svg",
    "/icons/admin",
    "/icons/sub/icon.png",
    // File names are matched exactly.
    "/favicon.ico.evil",
    "/favicon.ico/x",
    "/robots.txt/x",
    "/robots.txt.bak",
    "/sitemap.xml/x",
    "/manifest.webmanifestX",
    "/sw.jsx",
    "/sw.js/x",
    "/_next/staticx",
    "/_next/data/build/x.json",
  ])("runs for %s", (url) => {
    expect(matches(url)).toBe(true);
  });

  it.each([
    "/_next/static/chunks/main.js",
    "/_next/static/media/font.woff2",
    "/_next/image",
    "/_next/image?url=%2Flogo.png&w=64&q=75",
    "/favicon.ico",
    "/robots.txt",
    "/sitemap.xml",
    "/manifest.webmanifest",
    "/sw.js",
    "/icons/icon-192.png",
    "/logo.svg",
    "/x.webp",
  ])("skips the static file %s", (url) => {
    expect(matches(url)).toBe(false);
  });
});
