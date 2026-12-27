import { beforeEach, describe, expect, it, vi } from "vitest";
import { meFor } from "@/components/layout/testing";
import type { ProfileRow } from "./_lib/profile";
import { saveRoleProfile } from "./actions";

const requireMe = vi.fn();
vi.mock("@/lib/auth/require-me", () => ({ requireMe: () => requireMe() }));
const revalidatePath = vi.fn();
vi.mock("next/cache", () => ({
  revalidatePath: (path: string) => revalidatePath(path),
}));

const calls: [string, ...unknown[]][] = [];
let result: { data: unknown; error: { code: string } | null };
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    rpc: async (name: string, args: unknown) => {
      calls.push([name, args]);
      return result;
    },
  }),
}));

const EDIT = {
  role: "employee",
  home_page: "home/personal",
  daily_update_required: true,
  capacity_points_per_week: 20,
  default_kpi_codes: ["EMP-01"],
  get_started_steps: [
    {
      code: "profile",
      label: " Profile ",
      link_path: "/settings",
      required: true,
      due_working_days: 1,
    },
  ],
  joiner_items: [
    {
      item: "Laptop",
      category: "it",
      owner: "portal_admin",
      due_working_days: 0,
    },
  ],
};

const SEEN = { ...EDIT, capacity_points_per_week: 10 } as ProfileRow;
const update = () => (calls[0][1] as { p_new: Record<string, unknown> }).p_new;

beforeEach(() => {
  calls.length = 0;
  requireMe.mockReset();
  revalidatePath.mockReset();
  result = { data: { capacity_points_per_week: 20 }, error: null };
});

describe("saveRoleProfile", () => {
  it("checks the session before anything", async () => {
    requireMe.mockRejectedValue(new Error("NEXT_REDIRECT /login"));
    await expect(saveRoleProfile(EDIT, SEEN)).rejects.toThrow("NEXT_REDIRECT");
    expect(calls).toEqual([]);
  });

  it("HR: saves the setup columns of that role, as the person, never the home page or the KPIs", async () => {
    requireMe.mockResolvedValue(meFor("hr", "hr"));
    await expect(saveRoleProfile(EDIT, SEEN)).resolves.toEqual({
      ok: true,
      stored: { capacity_points_per_week: 20 },
    });
    expect(calls[0]).toMatchObject([
      "save_role_profile",
      { p_role: "employee", p_seen: SEEN },
    ]);
    expect(update()).not.toHaveProperty("home_page");
    expect(update()).not.toHaveProperty("default_kpi_codes");
    expect(update().get_started_steps).toEqual([
      {
        code: "profile",
        label: "Profile",
        link_path: "/settings",
        required: true,
        due_working_days: 1,
      },
    ]);
    expect(revalidatePath).toHaveBeenCalledWith("/admin/role-profiles");
  });

  it("the Business Head: the KPIs and the home page too (P2-T11)", async () => {
    requireMe.mockResolvedValue(meFor("business_head"));
    await saveRoleProfile(EDIT, SEEN);
    expect(update()).toHaveProperty("default_kpi_codes");
    expect(update()).toHaveProperty("home_page");
  });

  it("the Portal Admin: the home page only", async () => {
    requireMe.mockResolvedValue(meFor("portal_admin"));
    await saveRoleProfile(EDIT, SEEN);
    expect(update()).toEqual({ home_page: "home/personal" });
  });

  it("anyone else: nothing is sent", async () => {
    requireMe.mockResolvedValue(meFor("employee", "social_media"));
    await expect(saveRoleProfile(EDIT, SEEN)).resolves.toEqual({
      ok: false,
      message: "Your role cannot change role profiles.",
    });
    expect(calls).toEqual([]);
  });

  it("a bad value is refused before the database", async () => {
    requireMe.mockResolvedValue(meFor("hr", "hr"));
    const result1 = await saveRoleProfile(
      {
        ...EDIT,
        capacity_points_per_week: 999,
      },
      SEEN,
    );
    expect(result1.ok).toBe(false);
    expect(calls).toEqual([]);
  });

  it("says that somebody else changed it, and that nothing was saved (S-2)", async () => {
    requireMe.mockResolvedValue(meFor("hr", "hr"));
    result = { data: null, error: null };
    await expect(saveRoleProfile(EDIT, SEEN)).resolves.toMatchObject({
      ok: false,
      stale: true,
    });
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("the database's refusal is plain words, never its message", async () => {
    requireMe.mockResolvedValue(meFor("hr", "hr"));
    result = { data: null, error: { code: "42501" } };
    await expect(saveRoleProfile(EDIT, SEEN)).resolves.toEqual({
      ok: false,
      message: "Your role cannot change this part of the profile.",
    });
    result = { data: null, error: { code: "22023" } };
    const refused = await saveRoleProfile(EDIT, SEEN);
    expect(refused).toMatchObject({ ok: false });
    expect(JSON.stringify(refused)).not.toContain("22023");
    expect(revalidatePath).not.toHaveBeenCalled();
  });
});
