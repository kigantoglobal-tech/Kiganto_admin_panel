import { beforeEach, describe, expect, it, vi } from "vitest";

const me = { role: "team_lead", person: { id: "p1" } };
vi.mock("@/lib/auth/require-me", () => ({ requireMe: async () => me }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));

let found: unknown;
let allowed: unknown;
const inserts: Record<string, unknown>[] = [];
const rpc = vi.fn();
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    rpc: async (...args: unknown[]) => {
      rpc(...args);
      return { data: allowed, error: null };
    },
    from: () => {
      const query: Record<string, unknown> = {};
      for (const step of ["select", "eq", "limit"]) query[step] = () => query;
      query.maybeSingle = async () => ({ data: found, error: null });
      query.insert = async (row: Record<string, unknown>) => {
        inserts.push(row);
        return { error: null };
      };
      return query;
    },
  }),
}));

const { recordReview } = await import("./actions");
const { canFile } = await import("./_lib/data");

const ID = "e2e58000-0000-4000-8000-000000000001";
const form = (values: Record<string, string>) => {
  const data = new FormData();
  for (const [name, value] of Object.entries(values)) data.set(name, value);
  return data;
};

beforeEach(() => {
  inserts.length = 0;
  rpc.mockClear();
  me.role = "team_lead";
});

describe("recordReview", () => {
  const seen = "https://drive.example/a";

  it("approves only the files the person had on the page", async () => {
    found = { asset_url: "https://drive.example/b" };
    const approve = { id: ID, decision: "approved", files: seen };
    const refused = await recordReview({}, form(approve));
    expect(refused.error).toMatch(/files changed after you opened this page/);
    expect(refused.values?.decision).toBe("approved");
    expect(inserts).toEqual([]);

    found = { asset_url: seen };
    expect(await recordReview({}, form(approve))).toEqual({ saved: true });
    expect(inserts).toEqual([
      {
        decision: "approved",
        note: null,
        score: null,
        record_type: "studio_item",
        record_id: ID,
        reviewer_id: "p1",
      },
    ]);
  });

  it("takes a request for changes whatever the files are now", async () => {
    found = { asset_url: "https://drive.example/b" };
    expect(
      await recordReview(
        {},
        form({
          id: ID,
          decision: "changes_requested",
          note: "Crop tighter",
          files: seen,
        }),
      ),
    ).toEqual({ saved: true });
  });
});

describe("canFile", () => {
  it("asks the database for the Business Head and the Founder (P2-T11)", async () => {
    found = { id: "b1" };
    for (const role of ["business_head", "founder"]) {
      me.role = role;
      for (const answer of [false, true]) {
        allowed = answer;
        expect(await canFile()).toBe(answer);
      }
    }
    expect(rpc).toHaveBeenCalledWith("can_edit_brand_work", {
      p_brand_id: "b1",
      p_department_code: "studio",
    });
  });

  it("goes by role for the others", async () => {
    for (const [role, files] of [
      ["team_lead", true],
      ["account_manager", false],
      ["sales_head", false],
    ] as const) {
      me.role = role;
      expect(await canFile()).toBe(files);
    }
    expect(rpc).not.toHaveBeenCalled();
  });
});
