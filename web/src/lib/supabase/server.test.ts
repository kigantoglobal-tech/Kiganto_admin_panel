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
type PassedOptions = { cookieOptions?: unknown; cookies: { setAll: SetAll } };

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
