import { beforeEach, describe, expect, it, vi } from "vitest";

const requireMe = vi.fn();
vi.mock("@/lib/auth/require-me", () => ({ requireMe: () => requireMe() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));

type Call = { table: string; step: string; args: unknown[] };
const calls: Call[] = [];
let found: unknown = null;
let result: { data: unknown; error: unknown };
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    from: (table: string) => {
      const query: Record<string, unknown> = {
        then: (done: (value: unknown) => void) => done(result),
        maybeSingle: async () => ({ data: found, error: null }),
        single: async () => result,
      };
      for (const step of ["select", "insert", "update", "eq"])
        query[step] = (...args: unknown[]) => {
          calls.push({ table, step, args });
          return query;
        };
      return query;
    },
  }),
}));

const actions = await import("./actions");

const ID = "e2e57000-0000-4000-8000-000000000001";
const BRAND = "b0000000-0000-4000-8000-000000000001";
const form = (values: Record<string, string>) => {
  const data = new FormData();
  for (const [name, value] of Object.entries(values)) data.set(name, value);
  return data;
};
const sent = (step: "insert" | "update") =>
  calls.filter((c) => c.step === step).map((c) => c.args[0]);

beforeEach(() => {
  calls.length = 0;
  found = null;
  result = { data: [{ id: ID }], error: null };
  requireMe.mockReset();
  requireMe.mockResolvedValue({ role: "employee", person: { id: "p1" } });
});

describe("every action", () => {
  it("asks who is signed in before anything else (G-04)", async () => {
    requireMe.mockRejectedValue(new Error("signed out"));
    const all = Object.entries(actions) as [
      string,
      (state: object, data: FormData) => Promise<unknown>,
    ][];
    expect(all).toHaveLength(16);
    for (const [name, action] of all)
      await expect(action({}, form({ id: ID })), name).rejects.toThrow(
        "signed out",
      );
    expect(calls).toEqual([]);
  });
});

describe("moveEntry", () => {
  it("moves only from the status the page showed, and approving records the approval", async () => {
    expect(
      await actions.moveEntry(
        {},
        form({ id: ID, from: "content_received", to: "approved" }),
      ),
    ).toEqual({ saved: true });
    expect(sent("update")).toEqual([{ status: "approved", approved: true }]);
    expect(calls).toContainEqual({
      table: "campaign_creators",
      step: "eq",
      args: ["status", "content_received"],
    });
  });

  it("says so when somebody else moved it first", async () => {
    result = { data: [], error: null };
    const state = await actions.moveEntry(
      {},
      form({ id: ID, from: "live", to: "paid" }),
    );
    expect(state.error).toMatch(/has changed since you opened the page/);
    expect(state.saved).toBeUndefined();
  });
});

describe("saveDisclosure", () => {
  it("checks the post the person saw", async () => {
    await actions.saveDisclosure(
      {},
      form({ id: ID, disclosure: "yes", seen: "https://social.example/p/1" }),
    );
    expect(sent("update")).toEqual([{ disclosure_ok: true }]);
    expect(calls).toContainEqual({
      table: "campaign_creators",
      step: "eq",
      args: ["live_url", "https://social.example/p/1"],
    });
  });
});

describe("savePlan", () => {
  it("sends the days only when the form showed them", async () => {
    const plan = {
      id: ID,
      deliverables: "2 reels",
      due_on: "2027-01-05",
      received_on: "2027-01-04",
    };
    for (const days of ["none", "due", "both"])
      await actions.savePlan({}, form({ ...plan, days }));
    expect(sent("update")).toEqual([
      { deliverables: "2 reels" },
      { deliverables: "2 reels", due_on: "2027-01-05" },
      {
        deliverables: "2 reels",
        due_on: "2027-01-05",
        received_on: "2027-01-04",
      },
    ]);
  });
});

describe("outreach", () => {
  it("logs in the person's own name, with the campaign's brand", async () => {
    found = { brand_id: BRAND };
    await actions.logOutreach(
      {},
      form({
        creator_id: ID,
        channel: "email",
        about: `campaign:${ID}`,
        follow_up_on: "2027-01-05",
      }),
    );
    expect(sent("insert")).toEqual([
      {
        creator_id: ID,
        brand_id: BRAND,
        campaign_id: ID,
        channel: "email",
        follow_up_on: "2027-01-05",
        by_id: "p1",
      },
    ]);
  });

  it("ends the follow-up with an outcome, and keeps the choices when refused", async () => {
    result = { data: null, error: { code: "42501", message: "secret detail" } };
    const state = await actions.updateOutreach(
      {},
      form({
        id: ID,
        creator_id: ID,
        responded: "on",
        follow_up_on: "2027-01-05",
        outcome: "Agreed",
      }),
    );
    expect(sent("update")).toEqual([
      { responded: true, outcome: "Agreed", follow_up_on: null },
    ]);
    expect(state).toEqual({
      error: "You cannot make this change to this outreach.",
      values: expect.objectContaining({ responded: "on", outcome: "Agreed" }),
    });
  });
});

describe("saveProfile", () => {
  it("keeps the rates the form does not show and never touches contact details", async () => {
    found = { rate_card: { live: 700, reel: 100 } };
    await actions.saveProfile(
      {},
      form({
        id: ID,
        name: "Fixture",
        handle: "@fixture",
        platform: "instagram",
        sector_id: ID,
        rate_reel: "15,000",
        contact_email: "asha@creators.test",
      }),
    );
    const [patch] = sent("update") as Record<string, unknown>[];
    expect(patch.rate_card).toEqual({ live: 700, reel: 1_500_000 });
    expect(Object.keys(patch).filter((k) => /contact|rate_r/.test(k))).toEqual(
      [],
    );
  });
});
