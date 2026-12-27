// @vitest-environment node
import { createServerClient } from "@supabase/ssr";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { updateSession } from "./proxy";

// The options the proxy gives @supabase/ssr (P1-T23, P1-T27): Secure cookies
// on any host, the visitor's Vercel address as X-Forwarded-For on Vercel, and
// nothing forwarded on Netlify (the proxy is an edge function). The library is
// mocked so the options can be read; proxy.test.ts runs the real library.
vi.mock("@supabase/ssr", () => ({
  createServerClient: vi.fn(() => ({
    auth: {
      getClaims: vi.fn(async () => ({ data: null, error: new Error("none") })),
    },
  })),
}));

type PassedOptions = {
  cookieOptions?: { secure?: boolean };
  global?: { headers?: Record<string, string> };
};

function passedOptions(): PassedOptions {
  const call = vi.mocked(createServerClient).mock.calls.at(-1);
  if (!call) throw new Error("createServerClient was not called");
  return call[2] as unknown as PassedOptions;
}

const HEADERS = {
  "x-forwarded-proto": "http",
  "x-vercel-forwarded-for": "203.0.113.7",
  "x-nf-client-connection-ip": "203.0.113.8",
  "x-forwarded-for": "198.51.100.66",
};

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:54321");
  vi.stubEnv(
    "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
    "sb_publishable_test-only-value",
  );
  vi.mocked(createServerClient).mockClear();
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

describe("updateSession client options", () => {
  it("on Vercel: Secure cookies and the Vercel address forwarded", async () => {
    vi.stubEnv("VERCEL", "1");
    await updateSession(
      new NextRequest("http://os.example.test/inbox", { headers: HEADERS }),
    );
    expect(passedOptions().cookieOptions?.secure).toBe(true);
    expect(passedOptions().global?.headers).toEqual({
      "X-Forwarded-For": "203.0.113.7",
    });
  });

  it("on Netlify: Secure cookies, and no header trusted in the edge proxy", async () => {
    vi.stubEnv("SITE_ID", "00000000-0000-4000-8000-000000000000");
    await updateSession(
      new NextRequest("http://os.example.test/inbox", { headers: HEADERS }),
    );
    expect(passedOptions().cookieOptions?.secure).toBe(true);
    expect(passedOptions().global?.headers).toEqual({});
  });

  it("on a host we do not know: Secure cookies even over http (M-1)", async () => {
    vi.stubEnv(
      "NEXT_PUBLIC_SUPABASE_URL",
      "https://abcdefghijklmnopqrst.supabase.co",
    );
    await updateSession(
      new NextRequest("http://os.example.test/inbox", { headers: HEADERS }),
    );
    expect(passedOptions().cookieOptions?.secure).toBe(true);
    expect(passedOptions().global?.headers).toEqual({});
  });

  it("locally: no Secure on http and nothing forwarded", async () => {
    await updateSession(
      new NextRequest("http://127.0.0.1:3000/inbox", { headers: HEADERS }),
    );
    expect(passedOptions().cookieOptions?.secure).toBe(false);
    expect(passedOptions().global?.headers).toEqual({});
  });
});
