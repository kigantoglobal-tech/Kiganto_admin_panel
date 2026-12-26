import { beforeEach, describe, expect, it, vi } from "vitest";
import { meFor } from "@/components/layout/testing";
import { leadVersion } from "./_lib/lead-model";
import {
  assignLead,
  closeMetaLeads,
  disqualifyLead,
  markDuplicate,
  recordFirstContact,
  unmarkDuplicate,
} from "./lead-actions";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
const requireMe = vi.fn();
vi.mock("@/lib/auth/require-me", () => ({ requireMe: () => requireMe() }));

/** A stand-in for the database client: records each call, answers from a queue. */
let answers: { data?: unknown; error?: unknown }[] = [];
let calls: [string, unknown[]][][] = [];
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    rpc: async (name: string, args: unknown) => {
      calls.push([[name, [args]]]);
      return { error: null, ...answers.shift() };
    },
    from: () => {
      const steps: [string, unknown[]][] = [];
      calls.push(steps);
      const proxy: unknown = new Proxy(
        {},
        {
          get: (_, name: string) =>
            name === "then"
              ? (resolve: (value: unknown) => void) =>
                  resolve({ data: null, error: null, ...answers.shift() })
              : (...args: unknown[]) => {
                  steps.push([name, args]);
                  return proxy;
                },
        },
      );
      return proxy;
    },
  }),
}));

const REF = { id: "c0000000-0000-4000-8000-000000000001", code: "OPP-0001" };
const EXEC = "a0000000-0000-4000-8000-000000000006";
const LEAD = {
  stage: "lead",
  owner_id: null,
  qualification: "unqualified",
  duplicate_of: null,
} as const;
const SEEN = leadVersion(LEAD);

beforeEach(() => {
  answers = [];
  calls = [];
  requireMe.mockReset().mockResolvedValue(meFor("sales_ops"));
});

describe("assigning a lead", () => {
  it("writes only over the state the form was filled from, and gives back the new one", async () => {
    answers = [{ data: [{ ...LEAD, owner_id: EXEC }] }];
    expect(await assignLead(REF, { owner_id: EXEC }, SEEN)).toEqual({
      ok: true,
      message: "OPP-0001 has an owner now.",
      base: `lead|${EXEC}|unqualified|`,
    });
    expect(calls[0]).toEqual([
      ["update", [{ owner_id: EXEC }]],
      ["eq", ["id", REF.id]],
      ["eq", ["stage", "lead"]],
      ["is", ["owner_id", null]],
      ["eq", ["qualification", "unqualified"]],
      ["is", ["duplicate_of", null]],
      ["select", ["stage, owner_id, qualification, duplicate_of"]],
    ]);
  });
  it("says that somebody else was faster, and changes nothing", async () => {
    answers = [{ data: [] }, { data: { ...LEAD, owner_id: EXEC } }];
    expect(await assignLead(REF, { owner_id: EXEC }, SEEN)).toMatchObject({
      ok: false,
      error: expect.stringContaining("Someone changed this"),
    });
    // The lead is as it was seen: then the person may not write it.
    answers = [{ data: [] }, { data: LEAD }];
    expect(await assignLead(REF, { owner_id: EXEC }, SEEN)).toMatchObject({
      ok: false,
      error: expect.stringContaining("Nothing was saved"),
    });
  });
  it("asks for an owner, and does not trust a version from the page", async () => {
    expect(await assignLead(REF, { owner_id: "" }, SEEN)).toMatchObject({
      ok: false,
      fields: { owner_id: "Choose who gets this lead." },
    });
    for (const seen of [null, "", "lead", "lead|x|unqualified|", `${SEEN}|x`])
      expect((await assignLead(REF, { owner_id: EXEC }, seen)).ok).toBe(false);
    expect(calls).toEqual([]);
  });
  it("shows the database's own sentence", async () => {
    const message =
      "A lead is given to a Sales executive or the Head of Sales who can sign in.";
    answers = [{ error: { code: "P0001", message } }];
    expect(await assignLead(REF, { owner_id: EXEC }, SEEN)).toEqual({
      ok: false,
      error: message,
    });
  });
});

describe("duplicates", () => {
  it("marks by the other deal's code, and takes the mark off", async () => {
    const other = "c0000000-0000-4000-8000-000000000002";
    answers = [
      { data: { id: other } },
      { data: [{ ...LEAD, duplicate_of: other }] },
    ];
    expect(await markDuplicate(REF, { code: " opp-0002 " }, SEEN)).toEqual({
      ok: true,
      message: "OPP-0001 is marked as a duplicate of OPP-0002. Both are kept.",
      base: `lead||unqualified|${other}`,
    });
    expect(calls[0]).toContainEqual(["eq", ["code", "OPP-0002"]]);
    expect(calls[1][0]).toEqual(["update", [{ duplicate_of: other }]]);
    answers = [{ data: [LEAD] }];
    expect(await unmarkDuplicate(REF, `lead||unqualified|${other}`)).toEqual({
      ok: true,
      message: "OPP-0001 is no longer marked as a duplicate.",
      base: SEEN,
    });
  });
  it("names the field when the code is wrong or not theirs to see", async () => {
    expect(await markDuplicate(REF, { code: "Demo" }, SEEN)).toMatchObject({
      fields: { code: expect.stringContaining("for example OPP-0012") },
    });
    answers = [{ data: null }];
    expect(await markDuplicate(REF, { code: "OPP-0099" }, SEEN)).toMatchObject({
      fields: { code: "There is no deal OPP-0099 that you can see." },
    });
    expect(calls).toHaveLength(1);
  });
});

describe("disqualifying and first contact", () => {
  it("needs a reason and closes the lead with it", async () => {
    expect(await disqualifyLead(REF, { reason: "  " }, SEEN)).toMatchObject({
      fields: { reason: "Say why the lead is disqualified." },
    });
    answers = [
      { data: [{ ...LEAD, stage: "lost", qualification: "disqualified" }] },
    ];
    await disqualifyLead(REF, { reason: " Not a business " }, SEEN);
    expect(calls[0][0]).toEqual([
      "update",
      [
        {
          qualification: "disqualified",
          stage: "lost",
          lost_reason: "Not a business",
        },
      ],
    ]);
  });
  it("keeps the first contact that was recorded first", async () => {
    answers = [{ data: [{ id: REF.id }] }];
    expect(await recordFirstContact(REF)).toMatchObject({ ok: true });
    expect(calls[0]).toContainEqual(["is", ["first_contacted_at", null]]);
    answers = [{ data: [] }, { data: { first_contacted_at: "2027-01-04" } }];
    expect(await recordFirstContact(REF)).toMatchObject({
      ok: true,
      message: "The first contact is already recorded.",
    });
    answers = [{ data: [] }, { data: null }];
    expect(await recordFirstContact(REF)).toMatchObject({ ok: false });
  });
});

describe("leads from Meta that were added by hand", () => {
  it("closes what was on the page, and passes on a refusal", async () => {
    const newest = "2027-01-04T05:00:00.123456+00:00";
    expect(await closeMetaLeads(3, newest)).toMatchObject({ ok: true });
    expect(calls).toEqual([
      [["close_meta_leads", [{ p_count: 3, p_newest: newest }]]],
    ]);
    const message =
      "The leads from Meta changed meanwhile. Look at the new number first.";
    answers = [{ error: { code: "P0001", message } }];
    expect(await closeMetaLeads(3, newest)).toEqual({
      ok: false,
      error: message,
    });
    expect(await closeMetaLeads(0, newest)).toMatchObject({ ok: false });
    expect(await closeMetaLeads(1, "x")).toMatchObject({ ok: false });
    expect(calls).toHaveLength(2);
  });
});
