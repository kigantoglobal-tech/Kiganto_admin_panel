import { createBrowserClient } from "@supabase/ssr";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createClient, googleSignInAvailability } from "./browser";
import { isHttpsPage } from "./cookies";

vi.mock("@supabase/ssr", () => ({ createBrowserClient: vi.fn(() => ({})) }));
vi.mock("./cookies", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./cookies")>()),
  isHttpsPage: vi.fn(),
}));

const fetchMock = vi.fn();

function settingsResponse(body: unknown, ok = true) {
  return { ok, json: async () => body } as Response;
}

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:54321/");
  vi.stubEnv(
    "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
    "sb_publishable_test-only-value",
  );
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("googleSignInAvailability", () => {
  it("asks the auth settings endpoint with the publishable key", async () => {
    fetchMock.mockResolvedValue(
      settingsResponse({ external: { google: true } }),
    );
    await expect(googleSignInAvailability()).resolves.toBe("on");
    expect(fetchMock).toHaveBeenCalledWith(
      "http://127.0.0.1:54321/auth/v1/settings",
      expect.objectContaining({
        headers: { apikey: "sb_publishable_test-only-value" },
      }),
    );
  });

  it("reports Google switched off", async () => {
    fetchMock.mockResolvedValue(
      settingsResponse({ external: { google: false } }),
    );
    await expect(googleSignInAvailability()).resolves.toBe("off");
  });

  it("does not guess when the answer has another shape", async () => {
    fetchMock.mockResolvedValue(settingsResponse({ something: "else" }));
    await expect(googleSignInAvailability()).resolves.toBe("unknown");
  });

  it("does not guess when the endpoint fails", async () => {
    fetchMock.mockResolvedValue(settingsResponse(null, false));
    await expect(googleSignInAvailability()).resolves.toBe("unknown");
  });

  it("reports an unreachable auth server", async () => {
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));
    await expect(googleSignInAvailability()).resolves.toBe("unreachable");
  });
});

describe("createClient (browser)", () => {
  it("reads the page's protocol (jsdom serves http, so not https)", async () => {
    const { isHttpsPage: realIsHttpsPage } =
      await vi.importActual<typeof import("./cookies")>("./cookies");
    expect(window.location.protocol).toBe("http:");
    expect(realIsHttpsPage()).toBe(false);
  });

  it.each([
    ["an https page", true],
    ["an http page (local 127.0.0.1)", false],
  ])("writes the session cookies for %s with Secure %s", (_label, https) => {
    vi.mocked(isHttpsPage).mockReturnValue(https);
    createClient();
    expect(createBrowserClient).toHaveBeenLastCalledWith(
      "http://127.0.0.1:54321/",
      "sb_publishable_test-only-value",
      { cookieOptions: { path: "/", sameSite: "lax", secure: https } },
    );
  });
});
