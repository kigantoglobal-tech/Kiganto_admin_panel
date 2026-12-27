import { beforeEach, describe, expect, it, vi } from "vitest";
import { meFor } from "@/components/layout/testing";
import type { AppRole } from "@/lib/enums";
import {
  approveSow,
  askSowApproval,
  claimCall,
  createSow,
  draftCall,
  draftSow,
  draftSowLine,
  moveDeal,
  planCall,
  saveCall,
  saveContract,
  saveDeal,
  saveProposal,
  takeOffSowLine,
  withdrawSow,
} from "./actions";

const revalidatePath = vi.fn();
vi.mock("next/cache", () => ({
  revalidatePath: (path: string) => revalidatePath(path),
}));
const requireMe = vi.fn();
vi.mock("@/lib/auth/require-me", () => ({ requireMe: () => requireMe() }));

/** A stand-in for the database client: records each call, answers from a queue. */
type Answer = { data?: unknown; error?: unknown };
let answers: Answer[] = [];
let calls: { on: string; steps: [string, unknown[]][] }[] = [];
function chain(on: string) {
  const entry = { on, steps: [] as [string, unknown[]][] };
  calls.push(entry);
  const proxy: unknown = new Proxy(
    {},
    {
      get: (_, name: string) =>
        name === "then"
          ? (resolve: (value: unknown) => void) =>
              resolve({ data: null, error: null, ...answers.shift() })
          : (...args: unknown[]) => {
              entry.steps.push([name, args]);
              return proxy;
            },
    },
  );
  return proxy;
}
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    from: (table: string) => chain(table),
    rpc: (name: string, args: unknown) => {
      const run = chain(`rpc:${name}`);
      calls[calls.length - 1].steps.push(["args", [args]]);
      return run;
    },
  }),
}));

const REF = { id: "c0000000-0000-4000-8000-000000000001", code: "OPP-0001" };
const step = (index: number, name: string) =>
  calls[index].steps.find(([key]) => key === name)?.[1];
const as = (role: AppRole) => requireMe.mockResolvedValue(meFor(role));

beforeEach(() => {
  answers = [];
  calls = [];
  revalidatePath.mockReset();
  as("account_manager");
});

const DEAL = { company_name: "Demo Foods", source: "website" };
const SAVED = { data: [{ id: "x", updated_at: "u2" }] };

describe("saving a deal", () => {
  it("names the owner and the Account Manager only for the roles that may", async () => {
    answers = [SAVED, SAVED, SAVED];
    await saveDeal(REF, DEAL, "u1");
    as("sales_ops");
    await saveDeal(REF, DEAL, "u1");
    as("sales_head");
    await saveDeal(REF, DEAL, "u1");
    const patches = [0, 1, 2].map((index) => step(index, "update")?.[0]);
    expect(patches[0]).not.toHaveProperty("owner_id");
    expect(patches[0]).not.toHaveProperty("account_manager_id");
    expect(patches[1]).toHaveProperty("owner_id");
    expect(patches[1]).not.toHaveProperty("account_manager_id");
    expect(patches[2]).toHaveProperty("account_manager_id");
  });
  it("never says saved when no row was changed, and tells a changed record apart", async () => {
    answers = [{ data: [] }, { data: { updated_at: "u9" } }];
    expect(await saveDeal(REF, DEAL, "u1")).toMatchObject({
      ok: false,
      error: expect.stringContaining("Someone changed this"),
    });
    answers = [{ data: [] }, { data: null }];
    expect(await saveDeal(REF, DEAL, "u1")).toMatchObject({
      ok: false,
      error: expect.stringContaining("Nothing was saved"),
    });
  });
});

describe("moving a deal", () => {
  it("shows the gate's own reason and where to fix it", async () => {
    const message =
      "The client has not signed SOW version 1 yet. Mark it as signed before onboarding.";
    answers = [{ error: { code: "P0001", message, details: "stage_gate" } }];
    expect(await moveDeal(REF, { stage: "onboarding" })).toEqual({
      ok: false,
      error: message,
      code: "stage_gate",
      next: { label: "Go to SOW", href: "#sow" },
    });
  });
  it("sends the stage the page showed, and reloads the page when the deal is at another one", async () => {
    const message =
      "This deal is at Lost now. Someone moved it after you opened the page, so nothing was moved. Look at the deal again, then choose the stage.";
    answers = [{ error: { code: "P0001", message, details: "stage_changed" } }];
    expect(
      await moveDeal(REF, { stage: "pro_forma", seen_stage: "negotiation" }),
    ).toEqual({ ok: false, error: message, code: "stage_changed" });
    expect(step(0, "args")?.[0]).toMatchObject({
      p_stage: "pro_forma",
      p_seen_stage: "negotiation",
    });
    expect(revalidatePath).toHaveBeenCalledWith("/sales/OPP-0001");
  });
  it("does not reach the database without a lost reason", async () => {
    expect(await moveDeal(REF, { stage: "lost" })).toMatchObject({
      ok: false,
      fields: { lost_reason: "Say why the deal was lost." },
    });
    expect(calls).toHaveLength(0);
  });
});

describe("calls", () => {
  it("claims only a call nobody has, and names who was first", async () => {
    answers = [
      { data: [] },
      { data: { owner_id: "someone" } },
      { data: { full_name: "Farhan T.", display_name: null } },
    ];
    expect(await claimCall(REF, "call")).toEqual({
      ok: false,
      error: "Farhan T. has already taken this call.",
    });
    expect(step(0, "is")).toEqual(["owner_id", null]);
  });
  it("stores the answers under the database's keys and names the empty ones", async () => {
    answers = [
      { data: { kind: "c1", notes: { old: "kept" } } },
      {
        data: [
          { key: "goals", label: "Goals" },
          { key: "budget", label: "Budget" },
        ],
      },
      { data: { saved: true, id: "call", updated_at: "u2" } },
    ];
    const result = await saveCall(
      REF,
      "call",
      {
        status: "scheduled",
        scheduled_at: "2026-01-05T10:30",
        f_goals: " Grow ",
        f_budget: "",
        f_invented: "dropped",
      },
      "u1",
    );
    expect(result).toMatchObject({
      ok: true,
      message: "Call saved. Still empty: Budget.",
    });
    expect(calls[2].on).toBe("rpc:save_call");
    const sent = step(2, "args")?.[0] as { p_call: object };
    expect(sent).toMatchObject({ p_call_id: "call", p_version: "u1" });
    expect(sent.p_call).toMatchObject({
      notes: { old: "kept", goals: "Grow", budget: "" },
    });
    expect(sent.p_call).not.toHaveProperty("notes.invented");
  });
  it("plans a call and its meeting in one step", async () => {
    answers = [{ data: { saved: true, id: "k", updated_at: "u1" } }];
    const values = {
      kind: "c1",
      scheduled_at: "2099-01-05T10:30",
      minutes: "45",
      owner_id: "",
    };
    expect(await planCall(REF, values)).toMatchObject({
      ok: true,
      message: "Call planned. It is in the calendar too.",
    });
    expect(calls.map((call) => call.on)).toEqual(["rpc:save_call"]);
    expect(step(0, "args")?.[0]).toMatchObject({
      p_version: null,
      p_call: {
        opportunity_id: REF.id,
        kind: "c1",
        status: "scheduled",
        minutes: 45,
        scheduled_at: "2099-01-05T05:00:00.000Z",
      },
    });
    expect(revalidatePath).toHaveBeenCalledWith("/calendar");
  });
  it("says what is left to do by hand when the organiser of the meeting has left", async () => {
    answers = [
      { data: { kind: "c1", notes: {} } },
      { data: [] },
      {
        data: {
          saved: true,
          id: "k",
          updated_at: "u2",
          organiser_left: { in_google: true, guests: true },
        },
      },
    ];
    const result = await saveCall(
      REF,
      "k",
      { status: "scheduled", scheduled_at: "2099-01-05T10:30" },
      "u1",
    );
    expect(result).toMatchObject({
      ok: true,
      message: expect.stringMatching(
        /^Call saved\. .*a new meeting is booked.*Google Calendar still shows the old one.*Add the guests again/,
      ),
    });
  });
  it("says who is busy, saves nothing, and sends the reason with what was shown", async () => {
    const clash = {
      person_id: "a1",
      busy_from: "2099-01-05T05:00:00Z",
      busy_to: "2099-01-05T06:00:00Z",
      meeting_id: null,
      title: null,
    };
    const values = { kind: "c2", scheduled_at: "2099-01-05T10:30" };
    const people = {
      data: [{ id: "a1", full_name: "Harish T.", display_name: null }],
    };
    answers = [{ data: { saved: false, conflicts: [clash] } }, people];
    const first = await planCall(REF, values);
    expect(first).toMatchObject({
      ok: false,
      error: expect.stringContaining("Not saved yet"),
      clashes: { lines: [expect.stringMatching(/^Harish T\. is busy on/)] },
    });
    const seen = !first.ok ? (first.clashes?.seen ?? "") : "";
    answers = [{ data: { saved: false, conflicts: [clash] } }, people];
    expect(
      await planCall(REF, { ...values, clash_reason: " ", clash_seen: seen }),
    ).toMatchObject({
      fields: { clash_reason: "Say why it is booked over this." },
    });
    calls = [];
    answers = [{ data: { saved: true, id: "k", updated_at: "u1" } }];
    await planCall(REF, {
      ...values,
      clash_reason: "Only then",
      clash_seen: seen,
    });
    expect(step(0, "args")?.[0]).toMatchObject({
      p_conflict_reason: "Only then",
      p_seen: [clash],
    });
  });
});

describe("a call changed by someone else", () => {
  it.each([
    ["a save", saveCall],
    ["a draft", draftCall],
  ])(
    "reloads the page after %s that was refused, so the form gets the new version",
    async (_, write) => {
      answers = [
        { data: { kind: "c1", notes: {} } },
        { data: [{ key: "goals", label: "Goals" }] },
        write === saveCall ? { data: { saved: false } } : { data: [] },
        { data: { updated_at: "u9" } },
      ];
      const values = {
        status: "scheduled",
        scheduled_at: "2026-01-05T10:30",
        f_goals: "Grow",
      };
      expect(await write(REF, "call", values, "u1")).toMatchObject({
        ok: false,
        error: expect.stringContaining("Someone changed this"),
      });
      expect(revalidatePath).toHaveBeenCalledWith("/sales/OPP-0001");
    },
  );
});

describe("proposal prices", () => {
  const values = { value: "1,25,000", services: "social_media" };
  it("lets a Sales executive price a new version but never overwrite a price they cannot see", async () => {
    as("sales_exec");
    answers = [{}, SAVED];
    await saveProposal(REF, null, values, null);
    expect(step(0, "insert")?.[0]).toMatchObject({ value: 12_500_000 });
    await saveProposal(REF, "p1", values, "u1");
    expect(step(1, "update")?.[0]).not.toHaveProperty("value");
    expect(step(1, "update")?.[0]).not.toHaveProperty("monthly_value");
  });
});

describe("the brief to the Team Leads", () => {
  const values = { brief_sent_at: "2026-01-05T15:30" };
  it("is recorded by the Account Manager, the Business Head and the Founder, in UTC, and by nobody else", async () => {
    answers = [SAVED, SAVED];
    expect(await saveProposal(REF, "p1", values, "u1")).toMatchObject({
      ok: true,
    });
    expect(step(0, "update")?.[0]).toMatchObject({
      brief_sent_at: "2026-01-05T10:00:00.000Z",
    });
    as("sales_head");
    await saveProposal(REF, "p1", values, "u1");
    expect(step(1, "update")?.[0]).not.toHaveProperty("brief_sent_at");
    answers = [SAVED];
    as("founder");
    await saveProposal(REF, "p1", values, "u1");
    expect(step(2, "update")?.[0]).toHaveProperty("brief_sent_at");
  });
  it("is not in the future", async () => {
    expect(
      await saveProposal(
        REF,
        "p1",
        { brief_sent_at: "2099-01-05T15:30" },
        "u1",
      ),
    ).toMatchObject({ ok: false });
    expect(calls).toHaveLength(0);
  });
});

describe("SOW lines that were taken off", () => {
  it("does not copy them into the next version", async () => {
    const kept = { service_id: "sv1", deliverable: "Reels" };
    answers = [
      { data: { start_on: "2027-02-01" } },
      { data: { id: "sow2" } },
      { data: [kept] },
    ];
    expect(await createSow(REF, "sow1")).toMatchObject({ ok: true });
    // The lines of the old version are read without the archived ones, and exactly those are copied.
    expect(calls[2].on).toBe("sow_items");
    expect(step(2, "eq")).toEqual(["sow_id", "sow1"]);
    expect(step(2, "is")).toEqual(["archived_at", null]);
    expect(step(3, "insert")?.[0]).toEqual([{ ...kept, sow_id: "sow2" }]);
  });
  it("takes one off by its archive date, only as it was shown", async () => {
    answers = [SAVED];
    expect(await takeOffSowLine(REF, "line", "u1")).toMatchObject({ ok: true });
    expect(calls[0].on).toBe("sow_items");
    expect(step(0, "update")?.[0]).toEqual({
      archived_at: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T.*Z$/),
    });
    expect(calls[0].steps).toContainEqual(["eq", ["updated_at", "u1"]]);
    answers = [{ data: [] }, { data: { updated_at: "u9" } }];
    expect(await takeOffSowLine(REF, "line", "u1")).toMatchObject({
      ok: false,
      error: expect.stringContaining("Someone changed this"),
    });
  });
  it("shows the database's refusal once the SOW is signed", async () => {
    const message =
      "This SOW is signed, so its lines can no longer change. Write a new version for a change of scope.";
    answers = [{ error: { code: "P0001", message, details: "sow_signed" } }];
    expect(await takeOffSowLine(REF, "line", "u1")).toMatchObject({
      ok: false,
      error: message,
    });
  });
});

describe("the draft of a SOW (docs/09 §6)", () => {
  const values = { reporting_cadence: "Daily" };
  it("is saved while the version is being written", async () => {
    answers = [{ data: { status: "draft", approved_at: null } }, SAVED];
    expect(await draftSow(REF, "sow", values, "u1")).toMatchObject({
      ok: true,
      base: "u2",
    });
    expect(calls[1].steps).toContainEqual(["eq", ["updated_at", "u1"]]);
  });
  it.each([
    { status: "in_review", approved_at: null },
    { status: "draft", approved_at: "2027-01-01" },
    { status: "signed", approved_at: "2027-01-01" },
  ])(
    "never touches one that is $status, approved: $approved_at",
    async (now) => {
      answers = [{ data: now }];
      expect(await draftSow(REF, "sow", values, "u1")).toMatchObject({
        ok: false,
      });
      expect(calls).toHaveLength(1);
    },
  );
});

describe("the draft of a SOW line", () => {
  const values = {
    service_id: "c9000000-0000-4000-8000-000000000001",
    deliverable: "Reels",
  };
  it("is one step in the database, so no approval can come between", async () => {
    answers = [{ data: "u2" }];
    expect(await draftSowLine(REF, "sow", "line", values, "u1")).toMatchObject({
      ok: true,
      base: "u2",
    });
    expect(calls.map((call) => call.on)).toEqual(["rpc:draft_sow_line"]);
    expect(step(0, "args")?.[0]).toMatchObject({
      p_line_id: "line",
      p_line: { deliverable: "Reels" },
      p_version: "u1",
    });
  });
  it("says why nothing was saved", async () => {
    answers = [
      { data: null },
      { data: { status: "approved", approved_at: "2027-01-01" } },
    ];
    expect(await draftSowLine(REF, "sow", "line", values, "u1")).toMatchObject({
      error: expect.stringContaining("press Save"),
    });
    answers = [
      { data: null },
      { data: { status: "draft", approved_at: null } },
      { data: { updated_at: "u9" } },
    ];
    expect(await draftSowLine(REF, "sow", "line", values, "u1")).toMatchObject({
      error: expect.stringContaining("Someone changed this"),
    });
  });
});

describe("the performance terms of a contract", () => {
  it("are saved beside the other fields, in paise", async () => {
    answers = [
      { data: { pricing_model: "retainer", performance_terms: null } },
      SAVED,
    ];
    await saveContract(
      REF,
      "k1",
      {
        pricing_model: "hybrid",
        start_on: "2027-02-01",
        perf_rate: "10",
        perf_basis: "ad_spend_pct",
        perf_cap: "5,00,000",
      },
      "u1",
    );
    expect(calls[0].on).toBe("contracts_public");
    expect(step(1, "update")?.[0]).toMatchObject({
      pricing_model: "hybrid",
      performance_terms: {
        basis: "ad_spend_pct",
        rate: 10,
        cap_paise: 50_000_000,
      },
    });
  });
});

describe("withdrawing a SOW version", () => {
  it("keeps the row and marks it as replaced, only as it was shown", async () => {
    answers = [SAVED];
    expect(await withdrawSow(REF, "sow2", "u1")).toMatchObject({ ok: true });
    expect(calls[0].on).toBe("sows");
    expect(step(0, "update")?.[0]).toEqual({ status: "superseded" });
    expect(calls[0].steps).toContainEqual(["eq", ["updated_at", "u1"]]);
  });
});

describe("SOW approval", () => {
  const seen = { version: 1, monthly_value: 12_500_000, items: [] };
  it("goes to the database with the object that was shown", async () => {
    as("business_head");
    expect(await approveSow(REF, "sow", seen)).toEqual({ ok: true });
    expect(calls[0].on).toBe("rpc:approve_sow");
    expect(step(0, "args")?.[0]).toEqual({ p_sow_id: "sow", p_seen: seen });
  });
  it("comes back with the new values when something changed", async () => {
    const now = { ...seen, monthly_value: 1 };
    answers = [
      { error: { code: "P0001", message: "x", details: "stale_approval" } },
      { data: now },
    ];
    expect(await approveSow(REF, "sow", seen)).toMatchObject({
      ok: false,
      now,
    });
    expect(calls.map((call) => call.on)).toEqual([
      "rpc:approve_sow",
      "rpc:sow_approval_values",
    ]);
  });
  it("is asked for by the Account Manager, with what is missing in plain words", async () => {
    const message = "Before you send the SOW for approval, add the SOW file.";
    answers = [{ error: { code: "P0001", message } }];
    expect(await askSowApproval(REF, "sow", "u1")).toMatchObject({
      ok: false,
      error: message,
    });
    expect(step(0, "update")?.[0]).toEqual({ status: "in_review" });
  });
});
