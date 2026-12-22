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

describe("proxy matcher", () => {
  it.each([
    "/",
    "/login",
    "/inbox",
    "/brands/demo-foods",
    "/auth/callback",
    "/auth/signout",
  ])("runs for %s", (url) => {
    expect(unstable_doesMiddlewareMatch({ config, url })).toBe(true);
  });

  it.each([
    "/_next/static/chunks/main.js",
    "/_next/image",
    "/favicon.ico",
    "/robots.txt",
    "/manifest.webmanifest",
    "/sw.js",
    "/icons/icon-192.png",
    "/logo.svg",
  ])("skips the static file %s", (url) => {
    expect(unstable_doesMiddlewareMatch({ config, url })).toBe(false);
  });
});
