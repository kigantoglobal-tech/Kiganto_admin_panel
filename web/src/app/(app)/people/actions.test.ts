import { beforeEach, describe, expect, it, vi } from "vitest";
import { meFor } from "@/components/layout/testing";
import {
  acknowledgePolicy,
  askHr,
  giveRequestToHr,
  askLeave,
  assignPolicy,
  moveHrRequest,
  moveLeave,
  saveCapacity,
  savePerson,
  savePrivate,
  withdrawHrRole,
} from "./actions";
import { STALE } from "./_lib/schema";

const requireMe = vi.fn();
vi.mock("@/lib/auth/require-me", () => ({ requireMe: () => requireMe() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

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
      for (const name of ["insert", "update", "eq", "in", "is", "select"])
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

const ID = "40600000-0000-4000-8000-000000000001";
const ME = "a0000000-0000-4000-8000-000000000001";
const SEEN = "2027-01-04T05:00:00.123456+00:00";
function form(values: Record<string, string>) {
  const data = new FormData();
  for (const [k, v] of Object.entries(values)) data.set(k, v);
  return data;
}
const sent = (name: string) => calls.filter(([n]) => n === name);

beforeEach(() => {
  calls.length = 0;
  requireMe.mockReset();
  requireMe.mockResolvedValue(meFor("employee", "social_media"));
  result = { data: [{ id: ID }], error: null };
});

it.each([
  askLeave,
  moveLeave,
  askHr,
  moveHrRequest,
  giveRequestToHr,
  withdrawHrRole,
  assignPolicy,
  acknowledgePolicy,
  savePerson,
  saveCapacity,
  savePrivate,
])("checks the session before anything (%o)", async (action) => {
  requireMe.mockRejectedValue(new Error("NEXT_REDIRECT /login"));
  await expect(action({}, form({}))).rejects.toThrow("NEXT_REDIRECT /login");
  expect(calls).toEqual([]);
});

describe("leave", () => {
  const ASK = {
    from_date: "2027-01-04",
    to_date: "2027-01-06",
    kind: "casual",
    reason: " family ",
  };

  it("asks for the signed-in person, whoever the form names", async () => {
    const state = await askLeave({}, form({ ...ASK, person_id: ID }));
    expect(state.saved).toBe(true);
    expect(sent("insert")).toEqual([
      ["insert", { ...ASK, reason: "family", person_id: ME }],
    ]);
  });

  it("keeps what was typed when it is refused, here or by the database", async () => {
    const wrong = { ...ASK, to_date: "2027-01-01" };
    expect(await askLeave({}, form(wrong))).toEqual({
      fields: { to_date: "The last day is on or after the first day." },
      values: wrong,
    });
    expect(calls).toEqual([]);
    result = {
      data: null,
      error: {
        code: "22023",
        message: "leave_requests: these dates overlap another request",
      },
    };
    expect(await askLeave({}, form(ASK))).toEqual({
      error: "These dates overlap another request of yours.",
      values: ASK,
    });
  });

  it.each([
    [
      "leave_requests: these dates are before the joining date or after the last working day",
      "These dates are before the joining date or after the last working day.",
    ],
    [
      "leave_requests: only HR, the Business Head or the Founder cancels leave that has started, never their own",
      "This leave has started, so HR, the Business Head or the Founder changes it.",
    ],
  ])("says in plain words: %s", async (message, words) => {
    result = { data: null, error: { code: "42501", message } };
    expect((await askLeave({}, form(ASK))).error).toBe(words);
  });

  it("decides only the version the person saw, while it waits", async () => {
    await moveLeave({}, form({ id: ID, seen: SEEN, to: "approved" }));
    expect(sent("update")).toEqual([["update", { status: "approved" }]]);
    expect(sent("eq")).toEqual([
      ["eq", "id", ID],
      ["eq", "updated_at", SEEN],
    ]);
    expect(sent("in")).toEqual([["in", "status", ["pending"]]]);
  });

  it("a row that did not match is a refusal, not a success", async () => {
    result = { data: [], error: null };
    const state = await moveLeave(
      {},
      form({ id: ID, seen: SEEN, to: "declined" }),
    );
    expect(state.saved).toBeUndefined();
    expect(state.error).toMatch(/changed/);
  });

  it("takes no other status", async () => {
    await moveLeave({}, form({ id: ID, seen: SEEN, to: "pending" }));
    expect(calls).toEqual([]);
  });
});

describe("HR requests and policies", () => {
  it("raises a request for the signed-in person", async () => {
    const state = await askHr(
      {},
      form({ summary: " A letter ", readers: "hr", readers_shown: "hr" }),
    );
    expect(sent("insert")).toEqual([
      ["insert", { summary: "A letter", person_id: ME, founder_only: false }],
    ]);
    expect(state.message).toBe("Sent to HR.");
  });

  it("sends one about the Business Head to the Founder alone, and nothing without saying who reads it", async () => {
    const state = await askHr(
      {},
      form({
        summary: "About them",
        readers: "founder",
        readers_shown: "founder",
      }),
    );
    expect(sent("insert")).toEqual([
      ["insert", { summary: "About them", person_id: ME, founder_only: true }],
    ]);
    expect(state.message).toBe("Sent to the Founder, and to nobody else.");
    calls.length = 0;
    expect(
      (await askHr({}, form({ summary: "About them" }))).fields?.readers,
    ).toBe("Nothing was sent. Choose who reads it.");
    expect(calls).toEqual([]);
    // F-1: what the form says and what its radio shows are not the same, or
    // there are two answers, or one is missing: nothing is guessed.
    const unclear: Record<string, string>[] = [
      { readers: "hr", readers_shown: "founder" },
      { readers: "founder", readers_shown: "hr" },
      { readers: "hr" },
      { readers: "founder" },
      { readers_shown: "founder" },
    ];
    for (const said of unclear)
      expect(
        (await askHr({}, form({ summary: "About them", ...said }))).fields
          ?.readers,
      ).toMatch(/^Nothing was sent/);
    const twice = form({
      summary: "About them",
      readers: "founder",
      readers_shown: "founder",
    });
    twice.append("readers", "founder");
    expect((await askHr({}, twice)).fields?.readers).toMatch(/^Nothing/);
    expect(calls).toEqual([]);
    result = {
      data: null,
      error: {
        code: "P0001",
        message:
          "hr_requests: no Founder can sign in now, so nobody would read it",
      },
    };
    expect(
      (
        await askHr(
          {},
          form({
            summary: "About them",
            readers: "founder",
            readers_shown: "founder",
          }),
        )
      ).error,
    ).toMatch(/^It was not sent/);
  });

  it("the Founder gives one to HR only after the warning, the version they saw", async () => {
    expect(
      (await giveRequestToHr({}, form({ id: ID, seen: SEEN }))).fields?.sure,
    ).toMatch(/warning/);
    expect(calls).toEqual([]);
    result = { data: null, error: null };
    expect(
      await giveRequestToHr({}, form({ id: ID, seen: SEEN, sure: "yes" })),
    ).toMatchObject({ saved: true });
    expect(sent("rpc")).toEqual([
      ["rpc", "give_request_to_hr", { p_id: ID, p_seen: SEEN }],
    ]);
    result = { data: null, error: { code: "42501", message: "hr_requests x" } };
    expect(
      (await giveRequestToHr({}, form({ id: ID, seen: SEEN, sure: "yes" })))
        .error,
    ).toMatch(/^It was not given to HR/);
  });

  it("the Business Head takes back that somebody becomes HR", async () => {
    result = { data: null, error: null };
    expect((await withdrawHrRole({}, form({ id: ID }))).message).toBe(
      "Taken back. Their role stays.",
    );
    expect(sent("rpc")).toEqual([
      ["rpc", "withdraw_hr_request", { p_request_id: ID }],
    ]);
    result = { data: null, error: { code: "22023", message: "decided" } };
    expect((await withdrawHrRole({}, form({ id: ID }))).error).toMatch(
      /the Founder has decided meanwhile/,
    );
    expect((await withdrawHrRole({}, form({ id: "x" }))).error).toBe(
      "Open the page again.",
    );
  });

  it("does not repeat an identity number in the message", async () => {
    result = {
      data: null,
      error: {
        code: "22023",
        message:
          "Request: this looks like a card, account, PAN or Aadhaar number; leave it out",
      },
    };
    const state = await askHr(
      {},
      form({ summary: "2345 6789 0123", readers: "hr", readers_shown: "hr" }),
    );
    expect(state.error).toBe(
      "This looks like a card, account, PAN or Aadhaar number. Leave it out.",
    );
  });

  it("assigns to everyone, a department or a person, and says who had it", async () => {
    result = { data: { assigned: 1, already: 2 }, error: null };
    const state = await assignPolicy(
      {},
      form({ policy: "Leave policy", who: `department:${ID}` }),
    );
    expect(state.message).toBe(
      "Assigned to 1 person. 2 people already had it.",
    );
    expect(sent("rpc")).toEqual([
      [
        "rpc",
        "assign_policy",
        { p_policy: "Leave policy", p_person_id: null, p_department_id: ID },
      ],
    ]);
    expect(
      (await assignPolicy({}, form({ policy: "x", who: "team" }))).fields,
    ).toEqual({ who: "Choose who it is for." });
  });

  it("acknowledges only the person's own, once", async () => {
    await acknowledgePolicy({}, form({ id: ID }));
    expect(sent("eq")).toEqual([
      ["eq", "id", ID],
      ["eq", "person_id", ME],
    ]);
    expect(sent("is")).toEqual([["is", "acknowledged_at", null]]);
  });
});

describe("the record", () => {
  const WAS = {
    full_name: "Jai Test",
    display_name: null,
    designation: "Designer",
    employee_code: "KG-0010",
    work_phone: null,
    location: "Pune",
    employment_type: "full_time",
    employment_status: "active",
    joined_on: "2026-01-05",
    probation_ends_on: null,
    manager_id: ID,
    capacity_points_per_week: 20,
    daily_update_required: true,
    working_days: [1, 2, 3, 4, 5, 6],
  };
  const FORM = {
    id: ID,
    was: JSON.stringify(WAS),
    full_name: "Jai Test",
    display_name: "",
    designation: "Designer",
    employee_code: "KG-0010",
    work_phone: "",
    location: "Pune",
    employment_type: "full_time",
    employment_status: "active",
    joined_on: "2026-01-05",
    probation_ends_on: "",
    capacity_points_per_week: "20",
    daily_update_required: "on",
    day_1: "on",
    day_2: "on",
    day_3: "on",
    day_4: "on",
    day_5: "on",
    day_6: "on",
  };

  it("writes nothing when nothing changed", async () => {
    expect((await savePerson({}, form(FORM))).saved).toBe(true);
    expect(calls).toEqual([]);
  });

  it("writes only the changed fields, while each still holds its old value", async () => {
    const rest: Record<string, string> = { ...FORM };
    delete rest.day_6;
    const state = await savePerson(
      {},
      form({
        ...rest,
        designation: "Lead designer",
        work_phone: "+91 00000 40601",
      }),
    );
    const change = {
      designation: "Lead designer",
      work_phone: "+91 00000 40601",
      working_days: [1, 2, 3, 4, 5],
    };
    expect(sent("update")).toEqual([["update", change]]);
    expect(sent("eq")).toEqual([
      ["eq", "id", ID],
      ["eq", "designation", "Designer"],
      ["eq", "working_days", "{1,2,3,4,5,6}"],
    ]);
    expect(sent("is")).toEqual([["is", "work_phone", null]]);
    expect(state.stored).toEqual(change);
  });

  it("someone else changed the same field: nothing is saved and the typed text stays", async () => {
    result = { data: [], error: null };
    const typed = { ...FORM, location: "Mumbai" };
    expect(await savePerson({}, form(typed))).toEqual({
      error: STALE,
      stale: true,
      values: typed,
    });
  });

  it("never sends a role, a leaving date or the status of someone who left", async () => {
    await savePerson(
      {},
      form({ ...FORM, role: "founder", exit_on: "2027-01-01", location: "X" }),
    );
    expect(sent("update")).toEqual([["update", { location: "X" }]]);
    calls.length = 0;
    const state = await savePerson(
      {},
      form({ ...FORM, employment_status: "exited" }),
    );
    expect(state.fields).toEqual({ employment_status: "Choose the status." });
    expect(calls).toEqual([]);
  });

  it("an empty capacity stays missing, never 0", async () => {
    await savePerson({}, form({ ...FORM, capacity_points_per_week: "" }));
    expect(sent("update")).toEqual([
      ["update", { capacity_points_per_week: null }],
    ]);
  });

  it("an employment type not recorded stays so (Q-8)", async () => {
    await savePerson(
      {},
      form({
        ...FORM,
        was: JSON.stringify({ ...WAS, employment_type: null }),
        employment_type: "",
        location: "X",
      }),
    );
    expect(sent("update")).toEqual([["update", { location: "X" }]]);
  });

  it("a Team Lead's capacity goes alone", async () => {
    await saveCapacity(
      {},
      form({
        id: ID,
        was: '{"capacity_points_per_week":20}',
        capacity_points_per_week: "25",
        location: "X",
      }),
    );
    expect(sent("update")).toEqual([
      ["update", { capacity_points_per_week: 25 }],
    ]);
    expect(sent("eq")).toContainEqual(["eq", "capacity_points_per_week", 20]);
  });

  it("a form without its old values is not saved", async () => {
    const state = await savePerson({}, form({ ...FORM, was: "[]" }));
    expect(state.error).toBe("Open the page again.");
    expect(calls).toEqual([]);
  });
});

describe("private details", () => {
  const DETAILS = {
    personal_email: "jai.home@example.test",
    personal_phone: "+91 00000 40602",
    date_of_birth: "1999-02-03",
    emergency_contact: "T406 Contact",
  };
  const FORM = { id: ID, version: "v1", ...DETAILS, documents_complete: "on" };

  it.each([
    "founder",
    "business_head",
    "team_lead",
    "employee",
    "portal_admin",
  ] as const)("%s: refused before the database is asked", async (role) => {
    requireMe.mockResolvedValue(meFor(role));
    const state = await savePrivate({}, form(FORM));
    expect(state).toEqual({
      error: "Only HR reads and saves the private details.",
    });
    expect(calls).toEqual([]);
  });

  it("HR saves the version the form was filled from", async () => {
    requireMe.mockResolvedValue(meFor("hr"));
    result = { data: "v2", error: null };
    const state = await savePrivate({}, form(FORM));
    expect(sent("rpc")).toEqual([
      [
        "rpc",
        "save_person_private",
        {
          p_person_id: ID,
          p_version: "v1",
          p_details: DETAILS,
          p_documents_complete: true,
        },
      ],
    ]);
    expect(state.stored).toEqual({
      ...DETAILS,
      documents_complete: true,
      version: "v2",
    });
  });

  it("an older copy is refused, and no message repeats a value", async () => {
    requireMe.mockResolvedValue(meFor("hr"));
    result = {
      data: null,
      error: {
        code: "55000",
        message:
          "save_person_private: these details changed since you opened them",
      },
    };
    const state = await savePrivate({}, form(FORM));
    expect(state).toMatchObject({ error: STALE, stale: true });
    const wrong = await savePrivate(
      {},
      form({ ...FORM, personal_phone: "call me", personal_email: "nope" }),
    );
    expect(JSON.stringify(wrong.fields)).not.toMatch(/call me|nope/);
    expect(Object.keys(wrong.fields ?? {})).toEqual([
      "personal_email",
      "personal_phone",
    ]);
  });
});
