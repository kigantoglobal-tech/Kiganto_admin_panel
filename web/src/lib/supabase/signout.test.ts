// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createClient } from "./server";
import { handleSignOut } from "./signout";

vi.mock("./server", () => ({ createClient: vi.fn() }));

const signOut = vi.fn();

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

describe("handleSignOut", () => {
  beforeEach(() => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:54321");
    vi.stubEnv(
      "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
      "sb_publishable_test-only-value",
    );
  });

  it("signs out this browser and sends the person to /login", async () => {
    signOut.mockResolvedValue({ error: null });
    const response = await handleSignOut();
    expect(signOut).toHaveBeenCalledWith({ scope: "local" });
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe("/login");
  });

  it("still goes to /login when Supabase reports an error", async () => {
    signOut.mockResolvedValue({
      error: { name: "AuthRetryableFetchError", code: undefined },
    });
    const response = await handleSignOut();
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe("/login");
  });
});

describe("handleSignOut when the settings are missing", () => {
  it("goes to /login without calling Supabase", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", undefined);
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", undefined);
    const response = await handleSignOut();
    expect(createClient).not.toHaveBeenCalled();
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe("/login");
  });
});
