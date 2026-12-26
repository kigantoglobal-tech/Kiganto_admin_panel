import { beforeEach, describe, expect, it, vi } from "vitest";
import { meFor } from "@/components/layout/testing";
import { closeMeeting, respondToMeeting, saveMeeting } from "./actions";
import { conflictKey, parsePeople } from "./_lib/schema";

const requireMe = vi.fn();
vi.mock("@/lib/auth/require-me", () => ({ requireMe: () => requireMe() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`redirect ${to}`);
  },
}));

const calls: [string, unknown][] = [];
let result: { data: unknown; error: { code: string; message: string } | null };
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    rpc: async (name: string, args: unknown) => {
      calls.push([name, args]);
      return result;
    },
    from: (table: string) => ({
      update: (values: unknown) => {
        calls.push([table, values]);
        return { eq: () => ({ select: async () => result }) };
      },
    }),
  }),
}));

const ID = "27a00000-0000-4000-8000-000000000001";
const ME = "a0000000-0000-4000-8000-000000000001";
const TALENT = "a0000000-0000-4000-8000-000000000012";
const PEOPLE = JSON.stringify([
  { id: ME, required: true },
  { id: TALENT, required: true },
]);
const FORM: Record<string, string> = {
  kind: "internal",
  title: "Plan the week",
  starts: "2027-01-04T11:00",
  ends: "2027-01-04T11:30",
  people: PEOPLE,
};
const CLASH = {
  person_id: TALENT,
  busy_from: "2027-01-04T05:30:00Z",
  busy_to: "2027-01-04T06:30:00Z",
  meeting_id: null,
  title: null,
};
const SEEN = conflictKey({
  starts: FORM.starts,
  ends: FORM.ends,
  people: parsePeople(PEOPLE),
});

function form(values: Record<string, string>) {
  const data = new FormData();
  for (const [k, v] of Object.entries(values)) data.set(k, v);
  return data;
}
const sent = () =>
  calls[0][1] as {
    p_conflict_reason: string | null;
    p_seen: unknown;
    p_details: unknown;
  };
const SHOWN = { conflicts: [CLASH], seen: SEEN };

beforeEach(() => {
  calls.length = 0;
  requireMe.mockReset();
  requireMe.mockResolvedValue(meFor("account_manager"));
  result = { data: { saved: true, id: ID }, error: null };
});

describe("saveMeeting", () => {
  it("checks the session first", async () => {
    requireMe.mockRejectedValue(new Error("signed out"));
    await expect(saveMeeting({}, form(FORM))).rejects.toThrow("signed out");
    expect(calls).toEqual([]);
  });

  it("sends India times as instants and opens the saved meeting", async () => {
    await expect(saveMeeting({}, form(FORM))).rejects.toThrow(
      `redirect /calendar/${ID}`,
    );
    expect(sent().p_details).toMatchObject({
      starts_at: "2027-01-04T05:30:00.000Z",
      ends_at: "2027-01-04T06:00:00.000Z",
    });
  });

  it("shows a clash and keeps what was typed; nothing is saved", async () => {
    result = { data: { saved: false, conflicts: [CLASH] }, error: null };
    const state = await saveMeeting({}, form(FORM));
    expect(state).toMatchObject({ conflicts: [CLASH], seen: SEEN });
    expect(state.values?.title).toBe("Plan the week");
    expect(state.fields).toBeUndefined();
  });

  it("passes the reason for the clash that was shown", async () => {
    await expect(
      saveMeeting(SHOWN, form({ ...FORM, conflict_reason: "Urgent" })),
    ).rejects.toThrow("redirect");
    expect(sent()).toMatchObject({
      p_conflict_reason: "Urgent",
      p_seen: [CLASH],
    });
  });

  it("a clash that turned up since: the present list, and says so", async () => {
    const second = { ...CLASH, busy_from: "2027-01-04T05:45:00Z" };
    result = { data: { saved: false, conflicts: [second] }, error: null };
    const state = await saveMeeting(
      SHOWN,
      form({ ...FORM, conflict_reason: "Urgent" }),
    );
    expect(state.conflicts).toEqual([second]);
    expect(state.fields?.conflict_reason).toMatch(/clashes changed/);
    expect(state.values?.conflict_reason).toBe("Urgent");
  });

  it("drops the reason when the time changed since: the new clash is shown first", async () => {
    result = { data: { saved: false, conflicts: [CLASH] }, error: null };
    const state = await saveMeeting(
      SHOWN,
      form({
        ...FORM,
        ends: "2027-01-04T12:30",
        conflict_reason: "Urgent",
      }),
    );
    expect(sent()).toMatchObject({ p_conflict_reason: null, p_seen: [] });
    expect(state.fields).toBeUndefined();
    expect(state.conflicts).toHaveLength(1);
  });

  it("asks for the reason when it is left empty", async () => {
    result = { data: { saved: false, conflicts: [CLASH] }, error: null };
    const state = await saveMeeting(SHOWN, form(FORM));
    expect(state.fields?.conflict_reason).toMatch(/Say why/);
  });
});

describe("closeMeeting and respondToMeeting", () => {
  it("cancel is a status, never a delete", async () => {
    result = { data: [{ id: ID }], error: null };
    const state = await closeMeeting({}, form({ id: ID, status: "cancelled" }));
    expect([state, calls]).toEqual([
      { saved: true },
      [["meetings", { status: "cancelled" }]],
    ]);
  });

  it("says so when RLS changed no row", async () => {
    result = { data: [], error: null };
    const state = await closeMeeting({}, form({ id: ID, status: "done" }));
    expect(state.error).toBe("Only the organiser can change this meeting.");
  });

  it("refuses any other status or answer without a call", async () => {
    await closeMeeting({}, form({ id: ID, status: "scheduled" }));
    await respondToMeeting({}, form({ id: ID, response: "needs_action" }));
    expect(calls).toEqual([]);
  });

  it("answers for the signed-in person only: no person id is sent", async () => {
    result = { data: null, error: null };
    await respondToMeeting({}, form({ id: ID, response: "declined" }));
    expect(calls).toEqual([
      ["meeting_respond", { p_meeting_id: ID, p_response: "declined" }],
    ]);
  });
});
