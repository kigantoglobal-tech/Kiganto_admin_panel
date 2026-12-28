import { beforeEach, describe, expect, it, vi } from "vitest";
import { meFor } from "@/components/layout/testing";
import { connectSheet, setTab, startTab } from "./actions";

const requireMe = vi.fn();
vi.mock("@/lib/auth/require-me", () => ({ requireMe: () => requireMe() }));
const revalidatePath = vi.fn();
vi.mock("next/cache", () => ({
  revalidatePath: (path: string) => revalidatePath(path),
}));
const rpc = vi.fn();
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    rpc: (name: string, args: unknown) => rpc(name, args),
  }),
}));
const ID = "b0000000-0000-4000-8000-000000000001";

beforeEach(() => {
  requireMe.mockReset().mockResolvedValue(meFor("founder"));
  revalidatePath.mockReset();
  rpc.mockReset().mockResolvedValue({ data: null, error: null });
});

describe("the actions of /admin/google-sheets", () => {
  it("check the session first", async () => {
    requireMe.mockRejectedValue(new Error("NEXT_REDIRECT /login"));
    await expect(startTab(ID)).rejects.toThrow("NEXT_REDIRECT");
    expect(rpc).not.toHaveBeenCalled();
  });

  it("pass the choice on, no team as null", async () => {
    await expect(
      setTab({ tab: ID, kind: "tasks", person: ID, department: "" }),
    ).resolves.toEqual({ ok: true });
    expect(rpc).toHaveBeenCalledWith("sheet_tab_set", {
      p_tab: ID,
      p_kind: "tasks",
      p_person: ID,
      p_department: null,
    });
    expect(revalidatePath).toHaveBeenCalledWith("/admin/google-sheets");
  });

  it("send nothing that is not valid", async () => {
    expect((await setTab({ tab: ID, kind: "", person: ID })).ok).toBe(false);
    expect((await startTab("all")).ok).toBe(false);
    expect((await connectSheet("  ")).ok).toBe(false);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("show the database's own sentence, and never a fault's text", async () => {
    rpc.mockResolvedValue({
      data: null,
      error: { code: "42501", message: "Only the person this tab acts for" },
    });
    await expect(startTab(ID)).resolves.toEqual({
      ok: false,
      message: "Only the person this tab acts for",
    });
    rpc.mockResolvedValue({
      data: null,
      error: { code: "XX000", message: "relation x_secret" },
    });
    expect(JSON.stringify(await startTab(ID))).not.toContain("x_secret");
  });
});
