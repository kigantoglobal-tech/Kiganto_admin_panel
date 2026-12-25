// @vitest-environment node
import { redirect } from "next/navigation";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createClient } from "@/lib/supabase/server";
import { testSignIn } from "./actions";
import {
  TEST_EMAIL_MESSAGE,
  TEST_PASSWORD_MESSAGE,
  TEST_SIGN_IN_FAILED_MESSAGE,
  TEST_SIGN_IN_OFF_MESSAGE,
} from "./gate";

vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: vi.fn(() => {
    throw new Error("NEXT_REDIRECT");
  }),
}));

// Made-up test value, not a credential.
const PASSWORD = "Fixture-Passw0rd-only";
const signInWithPassword = vi.fn();
const signOut = vi.fn();
const signUp = vi.fn();

function form(fields: Record<string, string>) {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
}

function on() {
  vi.stubEnv("KIGANTO_TEST_SIGN_IN", "on");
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
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:54321");
  vi.stubEnv(
    "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
    "sb_publishable_test-only-value",
  );
}

function testUser(email = "jai.test@kigantoglobal.test", provider = "email") {
  return { data: { user: { email, app_metadata: { provider } } }, error: null };
}

const run = (fields: Record<string, string>) =>
  testSignIn({ error: null }, form(fields));

beforeEach(() => {
  signInWithPassword.mockReset();
  signOut.mockReset();
  signUp.mockReset();
  vi.mocked(redirect).mockClear();
  vi.mocked(createClient).mockReset();
  vi.mocked(createClient).mockResolvedValue({
    auth: { signInWithPassword, signOut, signUp },
  } as unknown as Awaited<ReturnType<typeof createClient>>);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("testSignIn", () => {
  it("is refused when the setting is off, before anything else", async () => {
    vi.stubEnv("KIGANTO_TEST_SIGN_IN", "");
    await expect(
      run({ email: "jai.test@kigantoglobal.test", password: PASSWORD }),
    ).resolves.toEqual({ error: TEST_SIGN_IN_OFF_MESSAGE });
    expect(createClient).not.toHaveBeenCalled();
  });

  it("is refused in Vercel production even with the setting on", async () => {
    on();
    vi.stubEnv("VERCEL_ENV", "production");
    await expect(
      run({ email: "jai.test@kigantoglobal.test", password: PASSWORD }),
    ).resolves.toEqual({ error: TEST_SIGN_IN_OFF_MESSAGE });
    expect(createClient).not.toHaveBeenCalled();
  });

  it("is refused on a Netlify deploy even with the setting on (P1-T27)", async () => {
    on();
    // A Netlify function at run time has SITE_ID, not CONTEXT.
    vi.stubEnv("SITE_ID", "00000000-0000-4000-8000-000000000000");
    await expect(
      run({ email: "jai.test@kigantoglobal.test", password: PASSWORD }),
    ).resolves.toEqual({ error: TEST_SIGN_IN_OFF_MESSAGE });
    expect(createClient).not.toHaveBeenCalled();
  });

  it("is refused on a host we do not know even with the setting on (M-1)", async () => {
    on();
    vi.stubEnv(
      "NEXT_PUBLIC_SUPABASE_URL",
      "https://abcdefghijklmnopqrst.supabase.co",
    );
    await expect(
      run({ email: "jai.test@kigantoglobal.test", password: PASSWORD }),
    ).resolves.toEqual({ error: TEST_SIGN_IN_OFF_MESSAGE });
    expect(createClient).not.toHaveBeenCalled();
  });

  it("refuses an address that is not a test address, without calling Supabase", async () => {
    on();
    for (const email of [
      "jai.test@kigantoglobal.com",
      "jai.test+x@kigantoglobal.test",
      "jai.test@sub.kigantoglobal.test",
    ]) {
      await expect(run({ email, password: PASSWORD })).resolves.toEqual({
        error: TEST_EMAIL_MESSAGE,
      });
    }
    expect(createClient).not.toHaveBeenCalled();
  });

  it("refuses a short password, without calling Supabase", async () => {
    on();
    await expect(
      run({ email: "jai.test@kigantoglobal.test", password: "short" }),
    ).resolves.toEqual({ error: TEST_PASSWORD_MESSAGE });
    expect(createClient).not.toHaveBeenCalled();
  });

  it("signs in and goes to the safe next path", async () => {
    on();
    signInWithPassword.mockResolvedValue(testUser());
    await expect(
      run({
        email: "Jai.Test@kigantoglobal.test",
        password: PASSWORD,
        next: "/brands?thread=42",
      }),
    ).rejects.toThrow("NEXT_REDIRECT");
    expect(signInWithPassword).toHaveBeenCalledWith({
      email: "jai.test@kigantoglobal.test",
      password: PASSWORD,
    });
    expect(redirect).toHaveBeenCalledWith("/brands?thread=42");
    expect(signUp).not.toHaveBeenCalled();
    expect(signOut).not.toHaveBeenCalled();
  });

  it("goes home instead of to an outside next path", async () => {
    on();
    signInWithPassword.mockResolvedValue(testUser());
    await expect(
      run({
        email: "jai.test@kigantoglobal.test",
        password: PASSWORD,
        next: "//evil.example",
      }),
    ).rejects.toThrow("NEXT_REDIRECT");
    expect(redirect).toHaveBeenCalledWith("/");
  });

  it("gives one answer for a wrong password or an unknown account", async () => {
    on();
    signInWithPassword.mockResolvedValue({
      data: { user: null, session: null },
      error: { name: "AuthApiError", code: "invalid_credentials" },
    });
    await expect(
      run({ email: "jai.test@kigantoglobal.test", password: PASSWORD }),
    ).resolves.toEqual({ error: TEST_SIGN_IN_FAILED_MESSAGE });
    expect(redirect).not.toHaveBeenCalled();
  });

  it("gives the same answer when Supabase cannot be reached", async () => {
    on();
    signInWithPassword.mockRejectedValue(new TypeError("fetch failed"));
    await expect(
      run({ email: "jai.test@kigantoglobal.test", password: PASSWORD }),
    ).resolves.toEqual({ error: TEST_SIGN_IN_FAILED_MESSAGE });
  });

  it("signs out again if the account is not an email-provider test account", async () => {
    on();
    signInWithPassword.mockResolvedValue(
      testUser("jai.test@kigantoglobal.test", "google"),
    );
    await expect(
      run({ email: "jai.test@kigantoglobal.test", password: PASSWORD }),
    ).resolves.toEqual({ error: TEST_SIGN_IN_FAILED_MESSAGE });
    expect(signOut).toHaveBeenCalledWith({ scope: "local" });
    expect(redirect).not.toHaveBeenCalled();
  });

  it("never puts the password in its answer", async () => {
    on();
    signInWithPassword.mockResolvedValue({
      data: { user: null, session: null },
      error: { name: "AuthApiError", message: PASSWORD },
    });
    const state = await run({
      email: "jai.test@kigantoglobal.test",
      password: PASSWORD,
    });
    expect(JSON.stringify(state)).not.toContain(PASSWORD);
  });
});
