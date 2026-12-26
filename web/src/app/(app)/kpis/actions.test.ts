// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const requireMe = vi.fn(async () => ({}));
vi.mock("@/lib/auth/require-me", () => ({ requireMe: () => requireMe() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
const rpc = vi.fn();
let unit = "pct";
const updated = vi.fn();
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    rpc: (...args: unknown[]) => rpc(...args),
    from: () => {
      const chain = {
        select: () => chain,
        eq: () => chain,
        maybeSingle: async () => ({ data: { unit } }),
        update: (change: unknown) => ({
          eq: () => ({ select: () => updated(change) }),
        }),
      };
      return chain;
    },
  }),
}));
const { saveTarget, saveWeights, setCounting } = await import("./actions");

const form = (values: Record<string, string>) => {
  const data = new FormData();
  for (const [name, value] of Object.entries(values)) data.set(name, value);
  return data;
};
const TARGET = {
  code: "FND-04",
  scope: "role",
  target: "90",
  baseline: "70",
  from: "2026-12-21",
  seen: "",
};
beforeEach(() => {
  unit = "pct";
  rpc.mockReset().mockResolvedValue({ data: "v2", error: null });
  updated.mockReset().mockResolvedValue({ data: [{ code: "x" }], error: null });
});

describe("a target", () => {
  it("in rupees is stored in paise, and comes back as it was typed", async () => {
    unit = "inr";
    const state = await saveTarget(
      {},
      form({ ...TARGET, target: "₹1,25,000.50", baseline: "1,00,000" }),
    );
    expect(rpc).toHaveBeenCalledWith("set_kpi_target", {
      p_kpi_code: "FND-04",
      p_scope_type: "role",
      p_scope_id: null,
      p_from: "2026-12-21",
      p_target: 12_500_050,
      p_baseline: 10_000_000,
      p_seen: null,
    });
    expect(state).toEqual({
      saved: true,
      stored: {
        version: "v2",
        target: "125000.50",
        baseline: "100000",
        from: "2026-12-21",
      },
    });
  });

  it("that is no number is refused beside its field; an empty baseline is none, not 0", async () => {
    const wrong = await saveTarget({}, form({ ...TARGET, target: "ninety" }));
    expect(wrong.fields).toHaveProperty("target");
    expect(rpc).not.toHaveBeenCalled();
    await saveTarget({}, form({ ...TARGET, baseline: "" }));
    expect(rpc.mock.calls[0][1]).toMatchObject({ p_baseline: null });
  });

  it("takes a comma only where it groups thousands: 4,5 is not 45", async () => {
    for (const typed of ["4,5", "45,", "1,2345", ",5", "1,25,00"]) {
      const state = await saveTarget({}, form({ ...TARGET, target: typed }));
      expect(state.fields, typed).toHaveProperty("target");
    }
    expect(rpc).not.toHaveBeenCalled();
    for (const [typed, stored] of [
      ["1,25,000", 125_000],
      ["125,000.5", 125_000.5],
      ["4.5", 4.5],
    ] as const) {
      await saveTarget({}, form({ ...TARGET, target: typed }));
      expect(rpc.mock.lastCall?.[1]).toMatchObject({ p_target: stored });
    }
  });

  it("over a newer one is refused as stale, with what was typed kept", async () => {
    rpc.mockResolvedValue({
      data: null,
      error: {
        code: "22023",
        message:
          "kpi_targets: the target was changed after this page was opened",
      },
    });
    const state = await saveTarget({}, form({ ...TARGET, seen: "v1" }));
    expect(rpc.mock.calls[0][1]).toMatchObject({ p_seen: "v1" });
    expect(state).toMatchObject({ stale: true, values: { target: "90" } });
    expect(state.error).toMatch(/Somebody else changed this/);
  });

  it("shows no database text it does not know", async () => {
    rpc.mockResolvedValue({
      data: null,
      error: { code: "XX000", message: "relation secret_table" },
    });
    const state = await saveTarget({}, form(TARGET));
    expect(state.error).toBe(
      "That did not work. Nothing was changed. Try again.",
    );
  });
});

describe("weights", () => {
  const seen = JSON.stringify({ "BH-01": 40, "BH-02": 60, "BH-03": null });
  const sent = { role: "business_head", department: "", seen };

  it("go in one save, with what the form was filled from", async () => {
    const state = await saveWeights(
      {},
      form({ ...sent, "BH-01": "33.33", "BH-02": "66.67", "BH-03": "" }),
    );
    const weights = { "BH-01": 33.33, "BH-02": 66.67, "BH-03": null };
    expect(rpc).toHaveBeenCalledWith("set_kpi_weights", {
      p_role: "business_head",
      p_department_code: null,
      p_weights: weights,
      p_seen: JSON.parse(seen),
    });
    expect(state.stored).toEqual({ version: JSON.stringify(weights), weights });
  });

  it("that do not add up say to what they do", async () => {
    const state = await saveWeights({}, form({ ...sent, "BH-01": "40.5" }));
    expect(state.error).toBe(
      "The weights add up to 40.5. They have to add up to exactly 100, or all be empty.",
    );
    expect(rpc).not.toHaveBeenCalled();
  });

  it("may all be taken off", async () => {
    const state = await saveWeights({}, form(sent));
    expect(state.saved).toBe(true);
  });
});

describe("what counts", () => {
  it("is what the button says, and a refusal says what is missing", async () => {
    await setCounting({}, form({ code: "BH-01", counts: "yes" }));
    expect(updated).toHaveBeenCalledWith({ active: true });
    updated.mockResolvedValue({
      data: null,
      error: {
        code: "22023",
        message: "kpi_definitions.active: set a target and a baseline first",
      },
    });
    const state = await setCounting({}, form({ code: "BH-01", counts: "yes" }));
    expect(state.error).toBe("Set a target and a baseline for this KPI first.");
  });

  it("is not saved when no row was changed (RLS)", async () => {
    updated.mockResolvedValue({ data: [], error: null });
    const state = await setCounting({}, form({ code: "BH-01", counts: "no" }));
    expect(state.error).toMatch(/You may not change this/);
  });
});
