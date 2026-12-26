import { afterEach, describe, expect, it, vi } from "vitest";
import {
  describeMissingEnv,
  getSupabaseEnv,
  requireSupabaseEnv,
  SupabaseConfigError,
} from "./env";

const LOCAL_URL = "http://127.0.0.1:54321";

function setEnv(url: string | undefined, key: string | undefined) {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", url);
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", key);
}

/** A made-up, unsigned JWT with the given payload (test data only). */
function fakeJwt(payload: Record<string, unknown>): string {
  const encode = (value: unknown) =>
    btoa(JSON.stringify(value))
      .replace(/=+$/, "")
      .replace(/\+/g, "-")
      .replace(/\//g, "_");
  return `${encode({ alg: "HS256", typ: "JWT" })}.${encode(payload)}.not-a-signature`;
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("getSupabaseEnv", () => {
  it("reports both names when nothing is set", () => {
    setEnv(undefined, undefined);
    expect(getSupabaseEnv()).toEqual({
      configured: false,
      missing: [
        "NEXT_PUBLIC_SUPABASE_URL",
        "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
      ],
    });
  });

  it("treats blank values as missing", () => {
    setEnv("  ", "");
    expect(getSupabaseEnv()).toMatchObject({ configured: false });
  });

  it("reports the one missing name", () => {
    setEnv(LOCAL_URL, undefined);
    expect(getSupabaseEnv()).toEqual({
      configured: false,
      missing: ["NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY"],
    });
  });

  it("accepts a publishable key", () => {
    setEnv(` ${LOCAL_URL} `, "sb_publishable_test-only-value");
    expect(getSupabaseEnv()).toEqual({
      configured: true,
      url: LOCAL_URL,
      publishableKey: "sb_publishable_test-only-value",
    });
  });

  it("accepts a legacy anon key", () => {
    const anonKey = fakeJwt({ iss: "supabase-demo", role: "anon" });
    setEnv(LOCAL_URL, anonKey);
    expect(getSupabaseEnv()).toMatchObject({
      configured: true,
      publishableKey: anonKey,
    });
  });

  it.each([
    ["a JWT for another role", fakeJwt({ role: "authenticated" })],
    ["a JWT without a role", fakeJwt({ sub: "x" })],
    ["a random string", "not-a-key"],
  ])("refuses %s without echoing it", (_label, key) => {
    setEnv(LOCAL_URL, key);
    expect(() => getSupabaseEnv()).toThrow(SupabaseConfigError);
    try {
      getSupabaseEnv();
    } catch (error) {
      expect((error as Error).message).toContain("not a publishable key");
      expect((error as Error).message).not.toContain(key);
    }
  });

  it("refuses the bare publishable prefix", () => {
    setEnv(LOCAL_URL, "sb_publishable_");
    expect(() => getSupabaseEnv()).toThrow(/not a publishable key/);
  });

  it.each(["not a url", "ftp://127.0.0.1:54321"])(
    "refuses the URL %s",
    (url) => {
      setEnv(url, "sb_publishable_test-only-value");
      expect(() => getSupabaseEnv()).toThrow(/http or https URL/);
    },
  );
});

describe("requireSupabaseEnv", () => {
  it("throws a message that names the missing settings", () => {
    setEnv(undefined, undefined);
    expect(() => requireSupabaseEnv()).toThrow(
      /NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY are not set/,
    );
  });

  it("returns the settings when they are set", () => {
    setEnv(LOCAL_URL, "sb_publishable_test-only-value");
    expect(requireSupabaseEnv()).toEqual({
      url: LOCAL_URL,
      publishableKey: "sb_publishable_test-only-value",
    });
  });
});

describe("describeMissingEnv", () => {
  it("says what to do", () => {
    expect(describeMissingEnv(["NEXT_PUBLIC_SUPABASE_URL"])).toBe(
      "Sign-in is not set up: NEXT_PUBLIC_SUPABASE_URL is not set. Copy web/.env.example to web/.env.local, fill in the values from `supabase status`, and restart the dev server.",
    );
  });
});
