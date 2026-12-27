// @vitest-environment node
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { handleAuthCallback } from "./callback";
import { AUTH_HOOK_REFUSAL } from "./routes";
import { createClient } from "./server";

vi.mock("./server", () => ({ createClient: vi.fn() }));

const ORIGIN = "http://127.0.0.1:3000";
const exchangeCodeForSession = vi.fn();

function callback(query: string) {
  return handleAuthCallback(
    new NextRequest(new URL(`/auth/callback${query}`, ORIGIN)),
  );
}

function configure() {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:54321");
  vi.stubEnv(
    "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
    "sb_publishable_test-only-value",
  );
}

beforeEach(() => {
  exchangeCodeForSession.mockReset();
  vi.mocked(createClient).mockReset();
  vi.mocked(createClient).mockResolvedValue({
    auth: { exchangeCodeForSession },
  } as unknown as Awaited<ReturnType<typeof createClient>>);
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("handleAuthCallback", () => {
  it("sends a request without a code to /login with an error", async () => {
    configure();
    const response = await callback("");
    expect(response.headers.get("location")).toBe(`/login?error=missing_code`);
    expect(createClient).not.toHaveBeenCalled();
  });

  it("keeps a safe next path on the way back to /login", async () => {
    configure();
    const response = await callback("?next=%2Fbrands%3Fthread%3D42");
    expect(response.headers.get("location")).toBe(
      `/login?next=%2Fbrands%3Fthread%3D42&error=missing_code`,
    );
  });

  it("reports a provider error with a fixed code, never its text", async () => {
    configure();
    const response = await callback(
      "?error=access_denied&error_code=signup_disabled&error_description=Call+this+number",
    );
    const location = response.headers.get("location") ?? "";
    expect(location).toBe(`/login?error=provider`);
    expect(location).not.toContain("Call");
  });

  it("reports the sign-in hook's refusal as not_allowed, without its text", async () => {
    configure();
    const query = new URLSearchParams({
      error: "access_denied",
      error_description: AUTH_HOOK_REFUSAL,
      next: "/brands?thread=42",
    });
    const response = await callback(`?${query}`);
    const location = response.headers.get("location") ?? "";
    expect(location).toBe(
      `/login?next=%2Fbrands%3Fthread%3D42&error=not_allowed`,
    );
    expect(location).not.toContain("HR");
    expect(createClient).not.toHaveBeenCalled();
  });

  it("reports a banned (exited) account as not_allowed", async () => {
    configure();
    const response = await callback(
      "?error=access_denied&error_code=user_banned&error_description=User+is+banned",
    );
    expect(response.headers.get("location")).toBe(`/login?error=not_allowed`);
  });

  it.each([
    ["a cancelled Google consent", "?error=access_denied"],
    [
      "a description that only looks like the refusal",
      `?error=access_denied&error_description=${encodeURIComponent(`${AUTH_HOOK_REFUSAL} Call 000`)}`,
    ],
    ["another error code", "?error=server_error&error_code=unexpected_failure"],
  ])("keeps %s as a provider error", async (_label, query) => {
    configure();
    const response = await callback(query);
    expect(response.headers.get("location")).toBe(`/login?error=provider`);
  });

  it("matches the refusal text in the auth hook migration", () => {
    // The hook (SQL) and this file must say the same words, or a refusal
    // would show the generic provider message instead of not_allowed.
    const dir = join(process.cwd(), "..", "supabase", "migrations");
    const file = readdirSync(dir).find((name) =>
      name.endsWith("_13_auth_hook.sql"),
    );
    expect(file).toBeDefined();
    const sql = readFileSync(join(dir, file ?? ""), "utf8");
    expect(sql).toContain(`'message', '${AUTH_HOOK_REFUSAL}'`);
  });

  it("reports missing Supabase settings", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", undefined);
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", undefined);
    const response = await callback("?code=abc");
    expect(response.headers.get("location")).toBe(
      `/login?error=not_configured`,
    );
    expect(createClient).not.toHaveBeenCalled();
  });

  it("sends a bad code to /login with an error", async () => {
    configure();
    exchangeCodeForSession.mockResolvedValue({
      data: { session: null, user: null },
      error: { name: "AuthApiError", code: "flow_state_not_found" },
    });
    const response = await callback("?code=not-a-real-code");
    expect(exchangeCodeForSession).toHaveBeenCalledWith("not-a-real-code");
    expect(response.headers.get("location")).toBe(
      `/login?error=exchange_failed`,
    );
  });

  it("sends a code exchange that throws to /login with an error", async () => {
    configure();
    exchangeCodeForSession.mockRejectedValue(new TypeError("fetch failed"));
    const response = await callback("?code=abc");
    expect(response.headers.get("location")).toBe(
      `/login?error=exchange_failed`,
    );
  });

  it("goes to the deep link after a good exchange", async () => {
    configure();
    exchangeCodeForSession.mockResolvedValue({ data: {}, error: null });
    const response = await callback(
      "?code=abc&next=%2Fbrands%2Fdemo-foods%3Fthread%3D42",
    );
    expect(response.headers.get("location")).toBe(
      `/brands/demo-foods?thread=42`,
    );
  });

  it.each([
    ["no code", ""],
    ["a provider error", "?error=access_denied"],
    ["a bad code", "?code=not-a-real-code"],
    ["a good code", "?code=abc&next=%2Finbox"],
  ])("keeps the redirect for %s out of every cache", async (_label, query) => {
    configure();
    exchangeCodeForSession.mockResolvedValue(
      query.includes("not-a-real-code")
        ? { data: {}, error: { name: "AuthApiError", code: "bad_code" } }
        : { data: {}, error: null },
    );
    const response = await callback(query);
    expect(response.status).toBe(307);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
  });

  it("puts the library's no-cache headers on the redirect with the session", async () => {
    configure();
    vi.mocked(createClient).mockImplementation(async (responseHeaders) => {
      // What @supabase/ssr does through setAll when it writes the session.
      responseHeaders?.set(
        "Cache-Control",
        "private, no-cache, no-store, must-revalidate, max-age=0",
      );
      responseHeaders?.set("Expires", "0");
      responseHeaders?.set("Pragma", "no-cache");
      return { auth: { exchangeCodeForSession } } as unknown as Awaited<
        ReturnType<typeof createClient>
      >;
    });
    exchangeCodeForSession.mockResolvedValue({ data: {}, error: null });
    const response = await callback("?code=abc&next=%2Finbox");
    expect(response.headers.get("location")).toBe("/inbox");
    expect(response.headers.get("cache-control")).toBe(
      "private, no-cache, no-store, must-revalidate, max-age=0",
    );
    expect(response.headers.get("expires")).toBe("0");
    expect(response.headers.get("pragma")).toBe("no-cache");
  });

  it.each([
    ["an absolute URL", "https%3A%2F%2Fevil.example"],
    ["a protocol-relative URL", "%2F%2Fevil.example"],
    ["a path that collapses to //", "%2F.%2F%2Fevil.example"],
  ])("goes home instead of to %s", async (_label, next) => {
    configure();
    exchangeCodeForSession.mockResolvedValue({ data: {}, error: null });
    const response = await callback(`?code=abc&next=${next}`);
    expect(response.headers.get("location")).toBe(`/`);
  });
});
