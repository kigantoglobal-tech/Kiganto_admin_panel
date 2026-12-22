import { beforeEach, describe, expect, it, vi } from "vitest";
import { MeUnavailableError } from "@/lib/auth/me";
import { searchRecords } from "./search-action";
import { meFor } from "./testing";

const getMe = vi.fn();
const rpc = vi.fn();

vi.mock("@/lib/auth/me", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/auth/me")>()),
  getMe: () => getMe(),
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ rpc }),
}));

const row = {
  kind: "brand",
  id: "d0000000-0000-4000-8000-000000000004",
  ref: "mock-motors",
  label: "Mock Motors",
  detail: "Pune",
  status: "active",
};

beforeEach(() => {
  getMe.mockReset();
  rpc.mockReset();
});

describe("searchRecords (Server Function)", () => {
  it("checks the session itself: no person, no database call", async () => {
    getMe.mockResolvedValue(null);
    expect(await searchRecords("Mock")).toEqual({ status: "no_access" });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("answers error, with no detail, when the person cannot be read", async () => {
    getMe.mockImplementation(async () => {
      throw new MeUnavailableError("public.me() failed (XX000).");
    });
    expect(await searchRecords("Mock")).toEqual({ status: "error" });
    expect(rpc).not.toHaveBeenCalled();
  });

  it.each([[""], [" a "], ["x".repeat(101)], [null], [42], [{ q: "Mock" }]])(
    "asks nothing for a query outside 2 to 100 characters (%j)",
    async (query) => {
      expect(await searchRecords(query)).toEqual({ status: "ok", results: [] });
      expect(getMe).not.toHaveBeenCalled();
      expect(rpc).not.toHaveBeenCalled();
    },
  );

  it("searches as the person, trimmed, 5 per kind, and links each record", async () => {
    getMe.mockResolvedValue(meFor("account_manager"));
    rpc.mockResolvedValue({
      data: [
        row,
        {
          kind: "task",
          id: "e0000000-0000-4000-8000-000000000017",
          ref: "KG-1017",
          label: "Escalation call",
          detail: "KG-1017",
          status: "assigned",
        },
        {
          kind: "person",
          id: "a0000000-0000-4000-8000-000000000014",
          ref: "a0000000-0000-4000-8000-000000000014",
          label: "Nikhil Test",
          detail: null,
          status: "portal_admin",
        },
        {
          kind: "opportunity",
          id: "f0000000-0000-4000-8000-000000000001",
          ref: "OPP-0001",
          label: "Trial Tea Company",
          detail: "OPP-0001",
          status: "lead",
        },
      ],
      error: null,
    });
    const answer = await searchRecords("  Mock  ");
    expect(rpc).toHaveBeenCalledWith("search_records", {
      p_query: "Mock",
      p_limit: 5,
    });
    expect(answer.status).toBe("ok");
    if (answer.status !== "ok") return;
    expect(answer.results.map((r) => r.href)).toEqual([
      "/brands/mock-motors",
      "/tasks/KG-1017",
      "/people/a0000000-0000-4000-8000-000000000014",
      "/sales/OPP-0001",
    ]);
  });

  it("answers error without the database message", async () => {
    getMe.mockResolvedValue(meFor("founder"));
    rpc.mockResolvedValue({
      data: null,
      error: { code: "42501", message: "permission denied for table x" },
    });
    const answer = await searchRecords("Mock");
    expect(answer).toEqual({ status: "error" });
    expect(JSON.stringify(answer)).not.toContain("permission");
  });

  it("answers error for rows of an unexpected shape", async () => {
    getMe.mockResolvedValue(meFor("founder"));
    rpc.mockResolvedValue({ data: [{ ...row, kind: "invoice" }], error: null });
    expect(await searchRecords("Mock")).toEqual({ status: "error" });
  });
});
