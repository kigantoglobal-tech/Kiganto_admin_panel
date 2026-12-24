// @vitest-environment node
import { createServerClient } from "@supabase/ssr";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { updateSession } from "./proxy";

// The options the proxy gives @supabase/ssr (P1-T23): Secure cookies on
// Vercel and the visitor's Vercel address as X-Forwarded-For. The library is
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
  "x-forwarded-for": "198.51.100.66",
};

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:54321");
  vi.stubEnv(
    "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
    "sb_publishable_test-only-value",
  );
  vi.mocked(createServerClient).mockClear();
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

  it("off Vercel: no Secure on http and nothing forwarded", async () => {
    vi.stubEnv("VERCEL", "");
    await updateSession(
      new NextRequest("http://127.0.0.1:3000/inbox", { headers: HEADERS }),
    );
    expect(passedOptions().cookieOptions?.secure).toBe(false);
    expect(passedOptions().global?.headers).toEqual({});
  });
});
