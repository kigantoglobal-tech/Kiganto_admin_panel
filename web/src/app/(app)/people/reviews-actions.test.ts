import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  acknowledgeReview,
  correctReview,
  manageReview,
  saveReview,
  shareReview,
  startReviews,
} from "./reviews-actions";

const db = vi.hoisted(() => ({ from: vi.fn(), rpc: vi.fn() }));
const { requireMe, revalidatePath, redirect } = vi.hoisted(() => ({
  requireMe: vi.fn(),
  revalidatePath: vi.fn(),
  redirect: vi.fn(),
}));
vi.mock("@/lib/auth/require-me", () => ({ requireMe }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => db }));
vi.mock("next/cache", () => ({ revalidatePath }));
vi.mock("next/navigation", () => ({ redirect }));

const ID = "50000000-0000-4000-8000-000000000001";
const JAI = "a0000000-0000-4000-8000-000000000010";
const TEXT = {
  score: 4,
  strengths: "Good",
  improvements: "",
  goals: [{ goal: "", due_on: null }],
  reason: "",
};
const form = (values: Record<string, string>) => {
  const data = new FormData();
  for (const [name, value] of Object.entries(values)) data.set(name, value);
  return data;
};
let rows: unknown[];
let filters: Record<string, unknown>;
beforeEach(() => {
  vi.clearAllMocks();
  rows = [
    { id: ID, person_id: JAI, full_name: "Jai Test", display_name: null },
  ];
  filters = {};
  db.rpc.mockResolvedValue({ data: "v2", error: null });
  db.from.mockImplementation(() => {
    const chain: Record<string, unknown> = {
      then: (done: (r: unknown) => unknown) =>
        done({ data: rows, error: null }),
      maybeSingle: async () => ({ data: rows[0], error: null }),
    };
    for (const name of ["select", "update", "in"]) chain[name] = () => chain;
    chain.eq = (column: string, value: unknown) => {
      filters[column] = value;
      return chain;
    };
    return chain;
  });
});

describe("review actions", () => {
  it("an autosave sends the version it was filled from and does not read the page again", async () => {
    expect(await saveReview({ id: ID, seen: "v1", text: TEXT })).toEqual({
      ok: true,
      seen: "v2",
    });
    expect(db.rpc).toHaveBeenCalledWith("save_performance_review", {
      p_id: ID,
      p_seen: "v1",
      p_score: 4,
      p_strengths: "Good",
      p_improvements: "",
      p_goals: [],
      p_reason: "",
    });
    expect(revalidatePath).not.toHaveBeenCalled();
    await saveReview({ id: ID, seen: "v1", text: TEXT, leaving: true });
    expect(revalidatePath).toHaveBeenCalled();
  });

  it("a refused save says whether the text was out of date", async () => {
    db.rpc.mockResolvedValue({
      data: null,
      error: {
        code: "22023",
        message:
          "performance_reviews: the text was changed after this page was opened",
      },
    });
    expect(await saveReview({ id: ID, seen: "v1", text: TEXT })).toMatchObject({
      ok: false,
      stale: true,
    });
    db.rpc.mockResolvedValue({ data: null, error: { message: "secret_x" } });
    const other = await shareReview({ id: ID, seen: "v1" });
    expect(other).toMatchObject({ ok: false, stale: false });
    expect(JSON.stringify(other)).not.toContain("secret_x");
  });

  it("starting says how many, and who was left out and why", async () => {
    db.rpc.mockResolvedValue({
      data: { started: 2, skipped: [{ id: JAI, why: "no_reviewer" }] },
      error: null,
    });
    rows = [{ id: JAI, full_name: "Jai Test", display_name: null }];
    const state = await startReviews(
      {},
      form({ cycle: "2026-Q4", due_on: "2027-01-15", who: "everyone" }),
    );
    expect(db.rpc.mock.calls[0][1]).toEqual({
      p_cycle: "2026-Q4",
      p_due_on: "2027-01-15",
      p_person_id: null,
    });
    expect(state.message).toMatch(/^Started 2 reviews\./);
    expect(state.skipped).toEqual([
      { name: "Jai Test", why: "nobody above them may write reviews" },
    ]);
    db.rpc.mockClear();
    const bad = await startReviews(
      {},
      form({ cycle: "x", due_on: "", who: "" }),
    );
    expect(Object.keys(bad.fields ?? {})).toEqual(["cycle", "due_on", "who"]);
    expect(db.rpc).not.toHaveBeenCalled();
  });

  it("another reviewer is named only while both values are what the form showed", async () => {
    const values = {
      id: ID,
      reviewer_id: JAI,
      due_on: "2027-01-20",
      was_reviewer: ID,
      was_due: "2027-01-15",
    };
    expect(await manageReview({}, form(values))).toMatchObject({ saved: true });
    expect(filters).toEqual({
      id: ID,
      status: "draft",
      reviewer_id: ID,
      due_on: "2027-01-15",
    });
    rows = [];
    expect(await manageReview({}, form(values))).toMatchObject({ stale: true });
  });

  it("a refused acknowledgement keeps the comment; a correction needs a reason and opens the new version", async () => {
    db.rpc.mockResolvedValue({ data: null, error: { message: "x" } });
    expect(
      await acknowledgeReview({}, form({ id: ID, comment: "Thanks" })),
    ).toMatchObject({ values: { comment: "Thanks" } });
    db.rpc.mockClear();
    expect(
      (await correctReview({}, form({ id: ID, reason: " " }))).fields?.reason,
    ).toMatch(/Say what was wrong/);
    expect(db.rpc).not.toHaveBeenCalled();
    db.rpc.mockResolvedValue({ data: ID, error: null });
    await correctReview({}, form({ id: ID, reason: "Wrong month" }));
    expect(redirect).toHaveBeenCalledWith(
      `/people/${JAI}?tab=reviews&review=${ID}`,
    );
  });
});
