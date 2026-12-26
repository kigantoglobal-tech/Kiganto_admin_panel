import { beforeEach, describe, expect, it, vi } from "vitest";
import { meFor } from "@/components/layout/testing";
import * as actions from "./actions";
import { STALE } from "./_lib/schema";

const requireMe = vi.fn();
vi.mock("@/lib/auth/require-me", () => ({ requireMe: () => requireMe() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`redirect ${to}`);
  },
}));

type Result = {
  data: unknown;
  error: { code: string; message?: string } | null;
};
const calls: [string, ...unknown[]][] = [];
let result: Result;
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    from: (table: string) => {
      calls.push(["from", table]);
      const chain: Record<string, unknown> = {
        then: (done: (r: Result) => unknown) => done(result),
      };
      for (const name of ["insert", "update", "eq", "is", "select", "single"])
        chain[name] = (...args: unknown[]) => {
          calls.push([name, ...args]);
          return chain;
        };
      return chain;
    },
    rpc: async (...args: unknown[]) => {
      calls.push(["rpc", ...args]);
      return result;
    },
  }),
}));

const ID = "40700000-0000-4000-8000-000000000001";
const DEPT = "c0000000-0000-4000-8000-000000000001";
const LEAD = "a0000000-0000-4000-8000-000000000009";
function form(values: Record<string, string>, people: string[] = []) {
  const data = new FormData();
  for (const [k, v] of Object.entries(values)) data.set(k, v);
  for (const p of people) data.append("people", p);
  return data;
}
const sent = (name: string) => calls.filter(([n]) => n === name);

beforeEach(() => {
  calls.length = 0;
  requireMe.mockReset();
  requireMe.mockResolvedValue(meFor("talent", "talent"));
  result = { data: [{ id: ID }], error: null };
});

it("every action asks who is signed in first", async () => {
  requireMe.mockRejectedValue(new Error("signed out"));
  const all = Object.values(actions).filter((a) => typeof a === "function");
  expect(all).toHaveLength(12);
  for (const action of all)
    await expect(action({}, form({}))).rejects.toThrow("signed out");
  expect(calls).toEqual([]);
});

describe("requisitions", () => {
  const values = {
    department_id: DEPT,
    role_title: " Video editor ",
    skills: "",
    urgency: "high",
    reason: "Load",
  };
  it("raises one in the person's own name, without a status or an approver", async () => {
    result = { data: { id: ID }, error: null };
    await expect(actions.raiseRequisition({}, form(values))).rejects.toThrow(
      `redirect /hiring/${ID}`,
    );
    expect(sent("insert")[0]?.[1]).toEqual({
      department_id: DEPT,
      role_title: "Video editor",
      skills: null,
      urgency: "high",
      reason: "Load",
      requested_by: meFor("talent").person.id,
    });
  });
  it("writes only what changed, and only over what the form was filled with", async () => {
    const was = { ...values, role_title: "Video editor", skills: null };
    const state = await actions.saveRequisition(
      {},
      form({
        ...values,
        id: ID,
        approved: "no",
        skills: "Premiere",
        was: JSON.stringify(was),
      }),
    );
    expect(sent("update")[0]?.[1]).toEqual({ skills: "Premiere" });
    expect(sent("is")).toEqual([["is", "skills", null]]);
    expect(state).toMatchObject({
      saved: true,
      stored: { skills: "Premiere" },
    });
    result = { data: [], error: null };
    expect(
      await actions.saveRequisition(
        {},
        form({ ...values, id: ID, skills: "Other", was: JSON.stringify(was) }),
      ),
    ).toMatchObject({ error: STALE, stale: true });
  });
  it("after approval sends the skills and the urgency only", async () => {
    await actions.saveRequisition(
      {},
      form({
        id: ID,
        approved: "yes",
        skills: "",
        urgency: "urgent",
        role_title: "Something else",
        was: JSON.stringify({ skills: null, urgency: "high" }),
      }),
    );
    expect(sent("update")[0]?.[1]).toEqual({ urgency: "urgent" });
  });
  it("decides the version that was read", async () => {
    await actions.decideRequisition(
      {},
      form({ id: ID, version: "v1", to: "approve", note: "" }),
    );
    expect(sent("rpc")[0]).toEqual([
      "rpc",
      "decide_requisition",
      { p_id: ID, p_seen: "v1", p_approve: true, p_note: null },
    ]);
    calls.length = 0;
    expect(
      await actions.decideRequisition(
        {},
        form({ id: ID, version: "v1", to: "decline", note: "" }),
      ),
    ).toMatchObject({ fields: { note: "Say why it is declined." } });
    expect(calls).toEqual([]);
  });
});

describe("candidates", () => {
  it("a refused save gives the typed text back and never repeats it in the message", async () => {
    result = {
      data: null,
      error: {
        code: "22023",
        message:
          "Name: this looks like a card, account, PAN or Aadhaar number; leave it out",
      },
    };
    const state = await actions.addCandidate(
      {},
      form({ id: ID, name: "Asha 4111", email: "asha@example.test" }),
    );
    expect(state.values?.name).toBe("Asha 4111");
    expect(state.error).toBe(
      "This looks like a card, account, PAN or Aadhaar number. Leave it out.",
    );
  });
  it("moves from the stage that was seen", async () => {
    await actions.moveCandidate(
      {},
      form({
        id: ID,
        version: "submitted",
        to: "interview",
        note: "",
        day: "2027-01-08",
      }),
    );
    expect(sent("rpc")[0]?.[2]).toEqual({
      p_id: ID,
      p_seen: "submitted",
      p_to: "interview",
      p_note: null,
      p_on: "2027-01-08",
    });
    result = {
      data: null,
      error: {
        code: "55000",
        message: "move_candidate: moved since you opened it",
      },
    };
    expect(
      await actions.moveCandidate(
        {},
        form({ id: ID, version: "submitted", to: "rejected", note: "x" }),
      ),
    ).toMatchObject({ error: STALE, stale: true });
  });
  it("saves the details with what the form was filled with", async () => {
    const was = {
      name: "Asha",
      email: null,
      source: null,
      owner_id: null,
      consent_on: null,
    };
    await actions.saveCandidate(
      {},
      form({
        id: ID,
        name: "Asha",
        consent_on: "2027-01-02",
        was: JSON.stringify(was),
      }),
    );
    expect(sent("rpc")[0]?.[2]).toEqual({
      p_id: ID,
      p_was: was,
      p_new: { ...was, consent_on: "2027-01-02" },
    });
  });
});

describe("interviews", () => {
  const values = {
    candidate_id: ID,
    interview_id: ID,
    version: "waiting",
    starts: "2027-01-08T11:00",
    ends: "2027-01-08T11:30",
    location: "",
  };
  const clash = {
    person_id: LEAD,
    busy_from: "2027-01-08T05:30:00Z",
    busy_to: "2027-01-08T06:00:00Z",
    meeting_id: null,
    title: null,
  };
  it("sends India time, and shows a clash before anything is saved", async () => {
    result = { data: { saved: false, conflicts: [clash] }, error: null };
    const first = await actions.bookInterview({}, form(values, [LEAD]));
    expect(sent("rpc")[0]?.[2]).toMatchObject({
      p_candidate_id: ID,
      p_interview_id: ID,
      p_version: "waiting",
      p_details: {
        starts_at: "2027-01-08T05:30:00.000Z",
        ends_at: "2027-01-08T06:00:00.000Z",
      },
      p_people: [LEAD],
      p_conflict_reason: null,
      p_seen: [],
    });
    expect(first).toMatchObject({
      conflicts: [clash],
      values: { people: LEAD },
    });
    expect(first.saved).toBeUndefined();
    // The same time and people, now with a reason.
    result = { data: { saved: true, id: "m" }, error: null };
    const second = await actions.bookInterview(
      first,
      form({ ...values, conflict_reason: "Only slot" }, [LEAD]),
    );
    expect(sent("rpc")[1]?.[2]).toMatchObject({
      p_conflict_reason: "Only slot",
      p_seen: [clash],
    });
    expect(second.saved).toBe(true);
    // Another time: the old clash does not count as shown.
    await actions.bookInterview(
      first,
      form(
        { ...values, starts: "2027-01-08T11:15", conflict_reason: "Only slot" },
        [LEAD],
      ),
    );
    expect(sent("rpc")[2]?.[2]).toMatchObject({
      p_conflict_reason: null,
      p_seen: [],
    });
  });
  it("needs an interviewer and a sensible end, without asking the database", async () => {
    expect(await actions.bookInterview({}, form(values))).toMatchObject({
      fields: { people: "Tick who interviews." },
    });
    expect(
      await actions.bookInterview(
        {},
        form({ ...values, ends: values.starts }, [LEAD]),
      ),
    ).toMatchObject({ fields: { ends: "The end must be after the start." } });
    expect(calls).toEqual([]);
  });
  it("calls off the booking that was seen", async () => {
    await actions.cancelInterview({}, form({ id: ID, version: "v7" }));
    expect(sent("rpc")).toEqual([
      ["rpc", "cancel_interview", { p_interview_id: ID, p_version: "v7" }],
    ]);
  });
  it("feedback needs a recommendation and words", async () => {
    expect(
      await actions.sendFeedback(
        {},
        form({ id: ID, recommendation: "", notes: " " }),
      ),
    ).toMatchObject({
      fields: {
        recommendation: "Choose your recommendation.",
        notes: "Say what you saw.",
      },
    });
    expect(calls).toEqual([]);
  });
});
