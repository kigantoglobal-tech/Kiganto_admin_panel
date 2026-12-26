// @vitest-environment node
import { createServerClient } from "@supabase/ssr";
import { cookies, headers } from "next/headers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createClient } from "./server";

vi.mock("@supabase/ssr", () => ({ createServerClient: vi.fn(() => ({})) }));
vi.mock("next/headers", () => ({ cookies: vi.fn(), headers: vi.fn() }));

type SetAll = (
  cookies: { name: string; value: string; options: Record<string, unknown> }[],
  headers: Record<string, string>,
) => void | Promise<void>;

/** The part of createServerClient's options these tests look at. */
type PassedOptions = {
  cookieOptions?: unknown;
  cookies: { setAll: SetAll };
  global?: { headers?: Record<string, string> };
};

const cookieStore = { getAll: vi.fn(() => []), set: vi.fn() };

const LIBRARY_CACHE_HEADERS = {
  "Cache-Control": "private, no-cache, no-store, must-revalidate, max-age=0",
  Expires: "0",
  Pragma: "no-cache",
};

function requestHeaders(init: Record<string, string>) {
  vi.mocked(headers).mockResolvedValue(
    new Headers(init) as unknown as Awaited<ReturnType<typeof headers>>,
  );
}

/** The options createClient passed to createServerClient. */
function passedOptions(): PassedOptions {
  const call = vi.mocked(createServerClient).mock.calls.at(-1);
  if (!call) throw new Error("createServerClient was not called");
  return call[2] as unknown as PassedOptions;
}

const setAll: SetAll = (...args) => passedOptions().cookies.setAll(...args);

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:54321");
  vi.stubEnv(
    "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
    "sb_publishable_test-only-value",
  );
  cookieStore.set.mockReset();
  vi.mocked(createServerClient).mockClear();
  vi.mocked(cookies).mockResolvedValue(
    cookieStore as unknown as Awaited<ReturnType<typeof cookies>>,
  );
  requestHeaders({ "x-forwarded-proto": "http", host: "127.0.0.1:3000" });
  // No host signals: a local run (lib/hosting.ts).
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
});

describe("createClient (server)", () => {
  it("writes cookies without Secure on local http", async () => {
    await createClient();
    expect(passedOptions().cookieOptions).toEqual({
      path: "/",
      sameSite: "lax",
      secure: false,
    });
  });

  it("writes Secure cookies when the request came over https", async () => {
    requestHeaders({ "x-forwarded-proto": "https", host: "os.example.test" });
    await createClient();
    expect(passedOptions().cookieOptions).toEqual({
      path: "/",
      sameSite: "lax",
      secure: true,
    });
  });

  it("writes Secure cookies on Vercel even when X-Forwarded-Proto says http (P1-T23)", async () => {
    vi.stubEnv("VERCEL", "1");
    requestHeaders({ "x-forwarded-proto": "http", host: "os.example.test" });
    await createClient();
    expect(passedOptions().cookieOptions).toEqual({
      path: "/",
      sameSite: "lax",
      secure: true,
    });
  });

  it("forwards the visitor's Vercel address to Supabase, never a client-sent X-Forwarded-For", async () => {
    vi.stubEnv("VERCEL", "1");
    requestHeaders({
      "x-forwarded-proto": "https",
      "x-vercel-forwarded-for": "203.0.113.7",
      "x-forwarded-for": "198.51.100.66",
    });
    await createClient();
    expect(passedOptions().global?.headers).toEqual({
      "X-Forwarded-For": "203.0.113.7",
    });
  });

  it("writes Secure cookies on Netlify even when X-Forwarded-Proto says http (P1-T27)", async () => {
    vi.stubEnv("SITE_ID", "00000000-0000-4000-8000-000000000000");
    requestHeaders({ "x-forwarded-proto": "http", host: "os.example.test" });
    await createClient();
    expect(passedOptions().cookieOptions).toEqual({
      path: "/",
      sameSite: "lax",
      secure: true,
    });
  });

  it("writes Secure cookies on a host we do not know, whatever X-Forwarded-Proto says (M-1)", async () => {
    vi.stubEnv(
      "NEXT_PUBLIC_SUPABASE_URL",
      "https://abcdefghijklmnopqrst.supabase.co",
    );
    await createClient();
    expect(passedOptions().cookieOptions).toMatchObject({ secure: true });
  });

  it("forwards the visitor's Netlify address to Supabase, never a client-sent X-Forwarded-For (P1-T27)", async () => {
    vi.stubEnv("SITE_ID", "00000000-0000-4000-8000-000000000000");
    requestHeaders({
      "x-forwarded-proto": "https",
      "x-nf-client-connection-ip": "203.0.113.8",
      "x-vercel-forwarded-for": "203.0.113.7",
      "x-forwarded-for": "198.51.100.66",
    });
    await createClient();
    expect(passedOptions().global?.headers).toEqual({
      "X-Forwarded-For": "203.0.113.8",
    });
  });

  it("forwards no address on Netlify when only a client-sent X-Forwarded-For is there", async () => {
    vi.stubEnv("SITE_ID", "00000000-0000-4000-8000-000000000000");
    requestHeaders({
      "x-forwarded-proto": "https",
      "x-forwarded-for": "198.51.100.66",
      "x-real-ip": "198.51.100.67",
    });
    await createClient();
    expect(passedOptions().global?.headers).toEqual({});
  });

  it("forwards no address locally, whatever the headers say", async () => {
    requestHeaders({
      "x-forwarded-proto": "http",
      "x-nf-client-connection-ip": "203.0.113.8",
      "x-vercel-forwarded-for": "203.0.113.7",
      "x-forwarded-for": "198.51.100.66",
    });
    await createClient();
    expect(passedOptions().global?.headers).toEqual({});
  });

  it("uses only the publishable key", async () => {
    await createClient();
    const call = vi.mocked(createServerClient).mock.calls.at(-1);
    expect(call?.[0]).toBe("http://127.0.0.1:54321");
    expect(call?.[1]).toBe("sb_publishable_test-only-value");
  });

  it("writes the cookies with the options the library gives", async () => {
    await createClient();
    await setAll(
      [
        {
          name: "sb-127-auth-token",
          value: "v",
          options: { path: "/", sameSite: "lax", secure: true, maxAge: 1 },
        },
      ],
      {},
    );
    expect(cookieStore.set).toHaveBeenCalledWith("sb-127-auth-token", "v", {
      path: "/",
      sameSite: "lax",
      secure: true,
      maxAge: 1,
    });
  });

  it("hands the library's no-cache headers to the route handler", async () => {
    const responseHeaders = new Headers();
    await createClient(responseHeaders);
    await setAll(
      [{ name: "sb-127-auth-token", value: "", options: { maxAge: 0 } }],
      LIBRARY_CACHE_HEADERS,
    );
    expect(Object.fromEntries(responseHeaders)).toEqual({
      "cache-control": LIBRARY_CACHE_HEADERS["Cache-Control"],
      expires: "0",
      pragma: "no-cache",
    });
  });

  it("does not fail in a Server Component, where cookies are read-only", async () => {
    cookieStore.set.mockImplementation(() => {
      throw new Error("Cookies can only be modified in a Server Action");
    });
    await createClient();
    expect(() =>
      setAll([{ name: "a", value: "b", options: {} }], {}),
    ).not.toThrow();
  });
});
