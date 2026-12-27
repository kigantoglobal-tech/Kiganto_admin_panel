import { beforeEach, describe, expect, it, vi } from "vitest";
import { ONCE } from "@/lib/once";
import { cancelReview, saveReview } from "./review-actions";

vi.mock("@/lib/auth/require-me", () => ({
  requireMe: async () => ({ person: { id: "me" } }),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
const rpc = vi.fn();
let row: unknown;
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    rpc: (...args: unknown[]) => rpc(...args),
    from: () => {
      const query: Record<string, unknown> = {};
      for (const step of ["select", "eq", "in"]) query[step] = () => query;
      query.maybeSingle = async () => ({ data: row, error: null });
      return query;
    },
  }),
}));

const ID = "c9000000-0000-4000-8000-000000000001";
const HELD = "2020-01-05T10:30";
const LATER = "2099-01-05T10:30";
const call = () => rpc.mock.calls[0][1];

beforeEach(() => {
  row = null;
  rpc.mockReset().mockResolvedValue({
    data: { saved: true, id: ID, updated_at: "v2" },
    error: null,
  });
});

describe("recording an account review", () => {
  it("stores a held one on the brand, with no deal, once", async () => {
    expect(
      await saveReview(
        "b1",
        null,
        { at: HELD, summary: " All well ", next_action: "", [ONCE]: ID },
        null,
      ),
    ).toEqual({ ok: true, message: "Account review recorded.", base: "v2" });
    expect(rpc.mock.calls[0][0]).toBe("save_call");
    expect(call()).toMatchObject({ p_call_id: ID, p_version: null });
    expect(call().p_call).toEqual({
      brand_id: "b1",
      kind: "account_review",
      owner_id: "me",
      status: "completed",
      scheduled_at: "2020-01-05T05:00:00.000Z",
      held_at: "2020-01-05T05:00:00.000Z",
      notes: { summary: "All well" },
      next_action: null,
    });
  });
  it("plans one that is still to come, and never calls it held", async () => {
    expect(await saveReview("b1", null, { at: LATER }, null)).toMatchObject({
      message: "Account review planned. It is in the calendar too.",
    });
    expect(call().p_call).toMatchObject({ status: "scheduled", held_at: null });
  });
  it("keeps the planned time when a planned review was held, and its other notes", async () => {
    row = { status: "scheduled", notes: { old: "kept" } };
    await saveReview("b1", ID, { at: HELD, summary: "Fine" }, "v1");
    expect(call()).toMatchObject({ p_call_id: ID, p_version: "v1" });
    expect(call().p_call).not.toHaveProperty("scheduled_at");
    expect(call().p_call).toMatchObject({
      status: "completed",
      notes: { old: "kept", summary: "Fine" },
    });
  });
  it("does not put a held review in the future", async () => {
    row = { status: "completed", notes: {} };
    expect(await saveReview("b1", ID, { at: LATER }, "v1")).toMatchObject({
      ok: false,
      fields: { at: expect.stringContaining("cannot be in the future") },
    });
    expect(rpc).not.toHaveBeenCalled();
  });
  it("says so when the person may not", async () => {
    rpc.mockResolvedValue({ data: null, error: { code: "42501" } });
    expect(
      await saveReview("b1", null, { at: HELD, summary: "x" }, null),
    ).toEqual({
      ok: false,
      error: "You cannot record reviews on this brand.",
    });
  });
  it("is taken back as cancelled, only as it was shown", async () => {
    expect(await cancelReview(ID, "v1")).toMatchObject({ ok: true });
    expect(call()).toMatchObject({
      p_call_id: ID,
      p_version: "v1",
      p_call: { status: "cancelled" },
    });
  });
});
