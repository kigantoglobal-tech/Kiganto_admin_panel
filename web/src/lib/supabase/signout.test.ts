// @vitest-environment node
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createClient } from "./server";
import { handleSignOut, SIGN_OUT_REFUSED_MESSAGE } from "./signout";

vi.mock("./server", () => ({ createClient: vi.fn() }));

const APP = "http://127.0.0.1:3000";
const signOut = vi.fn();

/** A sign-out POST as Next.js hands it over on local http, with a session cookie. */
function post(headers: Record<string, string>) {
  return new NextRequest(`${APP}/auth/signout`, {
    method: "POST",
    headers: {
      host: "127.0.0.1:3000",
      "x-forwarded-host": "127.0.0.1:3000",
      "x-forwarded-proto": "http",
      cookie: "sb-127-auth-token=test-only-session",
      ...headers,
    },
  });
}

/** What the app's own sign-out form sends. */
const FROM_THE_APP = { origin: APP, "sec-fetch-site": "same-origin" };

function configure() {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:54321");
  vi.stubEnv(
    "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
    "sb_publishable_test-only-value",
  );
}

beforeEach(() => {
  signOut.mockReset();
  vi.mocked(createClient).mockReset();
  vi.mocked(createClient).mockResolvedValue({
    auth: { signOut },
  } as unknown as Awaited<ReturnType<typeof createClient>>);
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("handleSignOut from the app's own page", () => {
  beforeEach(configure);

  it("signs out this browser and sends the person to /login", async () => {
    signOut.mockResolvedValue({ error: null });
    const response = await handleSignOut(post(FROM_THE_APP));
    expect(signOut).toHaveBeenCalledWith({ scope: "local" });
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe("/login");
    expect(response.headers.get("cache-control")).toBe("private, no-store");
  });

  it("puts the library's no-cache headers on the response", async () => {
    vi.mocked(createClient).mockImplementation(async (responseHeaders) => {
      // What @supabase/ssr does through setAll when it clears the cookies.
      responseHeaders?.set(
        "Cache-Control",
        "private, no-cache, no-store, must-revalidate, max-age=0",
      );
      responseHeaders?.set("Expires", "0");
      responseHeaders?.set("Pragma", "no-cache");
      return { auth: { signOut } } as unknown as Awaited<
        ReturnType<typeof createClient>
      >;
    });
    signOut.mockResolvedValue({ error: null });
    const response = await handleSignOut(post(FROM_THE_APP));
    expect(response.headers.get("cache-control")).toBe(
      "private, no-cache, no-store, must-revalidate, max-age=0",
    );
    expect(response.headers.get("expires")).toBe("0");
    expect(response.headers.get("pragma")).toBe("no-cache");
    expect(response.headers.get("location")).toBe("/login");
  });

  it("signs out when the browser sends no Origin but says same-origin", async () => {
    signOut.mockResolvedValue({ error: null });
    const response = await handleSignOut(
      post({ "sec-fetch-site": "same-origin" }),
    );
    expect(signOut).toHaveBeenCalledOnce();
    expect(response.status).toBe(303);
  });

  it("signs out when a browser without Sec-Fetch-Site sends the app's Origin", async () => {
    signOut.mockResolvedValue({ error: null });
    const response = await handleSignOut(post({ origin: APP }));
    expect(signOut).toHaveBeenCalledOnce();
    expect(response.status).toBe(303);
  });

  it("still goes to /login when Supabase reports an error", async () => {
    signOut.mockResolvedValue({
      error: { name: "AuthRetryableFetchError", code: undefined },
    });
    const response = await handleSignOut(post(FROM_THE_APP));
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe("/login");
  });
});

describe("handleSignOut from anywhere else", () => {
  beforeEach(configure);

  it.each([
    ["an Origin from another site", { origin: "https://evil.example" }],
    [
      "an Origin from another site, cross-site",
      { origin: "https://evil.example", "sec-fetch-site": "cross-site" },
    ],
    [
      "another subdomain of the same site",
      { origin: "https://other.example.test", "sec-fetch-site": "same-site" },
    ],
    ["another port on the same host", { origin: "http://127.0.0.1:3999" }],
    ["Sec-Fetch-Site: cross-site", { "sec-fetch-site": "cross-site" }],
    [
      "Sec-Fetch-Site: same-site, even with the app's Origin",
      { origin: APP, "sec-fetch-site": "same-site" },
    ],
    ["no Origin and no Sec-Fetch-Site", {}],
    ["no Origin and Sec-Fetch-Site: none", { "sec-fetch-site": "none" }],
    ["Origin: null without Sec-Fetch-Site", { origin: "null" }],
  ])(
    "refuses %s with 403 and leaves the cookies alone",
    async (_label, headers) => {
      const response = await handleSignOut(post(headers));
      expect(response.status).toBe(403);
      expect(await response.text()).toBe(SIGN_OUT_REFUSED_MESSAGE);
      expect(response.headers.get("location")).toBeNull();
      expect(response.headers.get("set-cookie")).toBeNull();
      expect(response.headers.get("cache-control")).toBe("private, no-store");
      expect(createClient).not.toHaveBeenCalled();
      expect(signOut).not.toHaveBeenCalled();
    },
  );

  it("logs the reason, never the Origin it was sent", async () => {
    await handleSignOut(post({ origin: "https://evil.example/<script>" }));
    expect(console.warn).toHaveBeenCalledWith(
      "[auth] sign-out refused (foreign-origin).",
    );
  });
});

describe("handleSignOut when the settings are missing", () => {
  it("goes to /login without calling Supabase", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", undefined);
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", undefined);
    const response = await handleSignOut(post(FROM_THE_APP));
    expect(createClient).not.toHaveBeenCalled();
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe("/login");
    expect(response.headers.get("cache-control")).toBe("private, no-store");
  });

  it("still refuses a POST from another site", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", undefined);
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", undefined);
    const response = await handleSignOut(
      post({ origin: "https://evil.example" }),
    );
    expect(response.status).toBe(403);
  });
});
