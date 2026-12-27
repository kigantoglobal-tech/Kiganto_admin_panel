import { beforeEach, describe, expect, it, vi } from "vitest";
import { meFor } from "@/components/layout/testing";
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
    from: (table: string) => {
      calls.push(["from", table]);
      const chain = {
        update: (value: unknown) => {
          calls.push(["update", value]);
          return chain;
        },
        eq: (column: string, value: unknown) => {
          calls.push(["eq", column, value]);
          return chain;
        },
        select: (columns: string) => {
          calls.push(["select", columns]);
          return Promise.resolve(result);
        },
      };
      return chain;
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

beforeEach(() => {
  calls.length = 0;
  requireMe.mockReset();
  revalidatePath.mockReset();
  result = { data: [{ role: "employee" }], error: null };
});

describe("saveRoleProfile", () => {
  it("checks the session before anything", async () => {
    requireMe.mockRejectedValue(new Error("NEXT_REDIRECT /login"));
    await expect(saveRoleProfile(EDIT)).rejects.toThrow("NEXT_REDIRECT");
    expect(calls).toEqual([]);
  });

  it("HR: saves the setup columns of that role, as the person, never the home page or the KPIs", async () => {
    requireMe.mockResolvedValue(meFor("hr", "hr"));
    await expect(saveRoleProfile(EDIT)).resolves.toEqual({ ok: true });
    expect(calls[0]).toEqual(["from", "role_profiles"]);
    const update = calls[1][1] as Record<string, unknown>;
    expect(update).not.toHaveProperty("home_page");
    expect(update).not.toHaveProperty("default_kpi_codes");
    expect(update.get_started_steps).toEqual([
      {
        code: "profile",
        label: "Profile",
        link_path: "/settings",
        required: true,
        due_working_days: 1,
      },
    ]);
    expect(calls.slice(2)).toEqual([
      ["eq", "role", "employee"],
      ["select", "role"],
    ]);
    expect(revalidatePath).toHaveBeenCalledWith("/admin/role-profiles");
  });

  it("the Business Head: the KPIs and the home page too (P2-T11)", async () => {
    requireMe.mockResolvedValue(meFor("business_head"));
    await saveRoleProfile(EDIT);
    const update = calls[1][1] as Record<string, unknown>;
    expect(update).toHaveProperty("default_kpi_codes");
    expect(update).toHaveProperty("home_page");
  });

  it("the Portal Admin: the home page only", async () => {
    requireMe.mockResolvedValue(meFor("portal_admin"));
    await saveRoleProfile(EDIT);
    expect(calls[1]).toEqual(["update", { home_page: "home/personal" }]);
  });

  it("anyone else: nothing is sent", async () => {
    requireMe.mockResolvedValue(meFor("employee", "social_media"));
    await expect(saveRoleProfile(EDIT)).resolves.toEqual({
      ok: false,
      message: "Your role cannot change role profiles.",
    });
    expect(calls).toEqual([]);
  });

  it("a bad value is refused before the database", async () => {
    requireMe.mockResolvedValue(meFor("hr", "hr"));
    const result1 = await saveRoleProfile({
      ...EDIT,
      capacity_points_per_week: 999,
    });
    expect(result1.ok).toBe(false);
    expect(calls).toEqual([]);
  });

  it("the database's refusal is plain words, never its message", async () => {
    requireMe.mockResolvedValue(meFor("hr", "hr"));
    result = { data: null, error: { code: "42501" } };
    await expect(saveRoleProfile(EDIT)).resolves.toEqual({
      ok: false,
      message: "Your role cannot change this part of the profile.",
    });
    result = { data: null, error: { code: "22023" } };
    const refused = await saveRoleProfile(EDIT);
    expect(refused).toMatchObject({ ok: false });
    expect(JSON.stringify(refused)).not.toContain("22023");
    expect(revalidatePath).not.toHaveBeenCalled();
  });
});
