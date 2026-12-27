// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createClient } from "@/lib/supabase/server";
import { getMe, loadMe, MeUnavailableError, meSchema } from "./me";

vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));

type ServerClient = Awaited<ReturnType<typeof createClient>>;

const getClaims = vi.fn();
const rpc = vi.fn();
const client = { auth: { getClaims }, rpc } as unknown as ServerClient;

// Fictional row, shaped like public.me() returns it (seed person 04).
const ROW = {
  person: {
    id: "a0000000-0000-4000-8000-000000000004",
    work_email: "dev.test@kigantoglobal.test",
    full_name: "Dev Test",
    display_name: "Dev T.",
    designation: "Operations Head",
    employment_status: "active",
    manager_id: "a0000000-0000-4000-8000-000000000002",
    avatar_url: null,
    first_sign_in_at: "2026-12-22T04:30:00.123456+00:00",
  },
  role: "operations_head",
  unit: {
    id: "00000000-0000-4000-8000-000000000001",
    code: "management",
    name: "Management",
  },
  department: {
    id: "00000000-0000-4000-8000-000000000002",
    code: "management",
    name: "Management",
  },
  grants: [
    {
      id: "f0000000-0000-4000-8000-000000000001",
      scope_type: "unit",
      scope_id: "00000000-0000-4000-8000-000000000003",
      expires_at: null,
    },
  ],
};

function signedIn(sub = "11111111-1111-4111-8111-111111111111") {
  getClaims.mockResolvedValue({ data: { claims: { sub } }, error: null });
}

beforeEach(() => {
  getClaims.mockReset();
  rpc.mockReset();
  vi.mocked(createClient).mockReset();
  vi.mocked(createClient).mockResolvedValue(client);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("loadMe", () => {
  it("returns null without a session, and does not call the database", async () => {
    getClaims.mockResolvedValue({ data: null, error: null });
    await expect(loadMe(client)).resolves.toBeNull();
    expect(rpc).not.toHaveBeenCalled();
  });

  it("returns null when the session check fails", async () => {
    getClaims.mockResolvedValue({
      data: null,
      error: { name: "AuthSessionMissingError" },
    });
    await expect(loadMe(client)).resolves.toBeNull();
    expect(rpc).not.toHaveBeenCalled();
  });

  it("reads public.me() for a session", async () => {
    signedIn();
    rpc.mockResolvedValue({ data: ROW, error: null });
    const me = await loadMe(client);
    expect(rpc).toHaveBeenCalledWith("me");
    expect(me?.person.id).toBe(ROW.person.id);
    expect(me?.role).toBe("operations_head");
    expect(me?.unit.code).toBe("management");
    expect(me?.department?.code).toBe("management");
    expect(me?.grants).toHaveLength(1);
  });

  it("returns null when the session belongs to no person (unlinked or exited)", async () => {
    signedIn();
    rpc.mockResolvedValue({ data: null, error: null });
    await expect(loadMe(client)).resolves.toBeNull();
  });

  it("accepts a person without a department", async () => {
    signedIn();
    rpc.mockResolvedValue({ data: { ...ROW, department: null }, error: null });
    await expect(loadMe(client)).resolves.toMatchObject({ department: null });
  });

  it("drops fields it does not know", async () => {
    signedIn();
    rpc.mockResolvedValue({
      data: {
        ...ROW,
        person: { ...ROW.person, personal_email: "x@example.test" },
        extra: true,
      },
      error: null,
    });
    const me = await loadMe(client);
    expect(me?.person).not.toHaveProperty("personal_email");
    expect(me).not.toHaveProperty("extra");
  });

  it("throws, without the database message, when public.me() fails", async () => {
    signedIn();
    rpc.mockResolvedValue({
      data: null,
      error: { code: "42501", message: "permission denied for function me" },
    });
    const error = await loadMe(client).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(MeUnavailableError);
    expect((error as Error).message).toContain("42501");
    expect((error as Error).message).not.toContain("permission denied");
  });

  it("throws on an unexpected shape instead of guessing", async () => {
    signedIn();
    rpc.mockResolvedValue({
      data: { ...ROW, role: "superuser" },
      error: null,
    });
    await expect(loadMe(client)).rejects.toBeInstanceOf(MeUnavailableError);
  });
});

describe("meSchema", () => {
  it("knows every app role", () => {
    for (const role of [
      "founder",
      "business_head",
      "digital_marketing_head",
      "operations_head",
      "sales_head",
      "sales_exec",
      "sales_ops",
      "account_manager",
      "team_lead",
      "employee",
      "hr",
      "talent",
      "finance",
      "portal_admin",
    ]) {
      expect(meSchema.safeParse({ ...ROW, role }).success, role).toBe(true);
    }
  });
});

describe("getMe", () => {
  it("returns null when sign-in is not set up, without making a client", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", undefined);
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", undefined);
    await expect(getMe()).resolves.toBeNull();
    expect(createClient).not.toHaveBeenCalled();
  });

  it("uses the server client (the person's own session)", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:54321");
    vi.stubEnv(
      "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
      "sb_publishable_test-only-value",
    );
    signedIn();
    rpc.mockResolvedValue({ data: ROW, error: null });
    await expect(getMe()).resolves.toMatchObject({ role: "operations_head" });
    expect(createClient).toHaveBeenCalledTimes(1);
  });
});
