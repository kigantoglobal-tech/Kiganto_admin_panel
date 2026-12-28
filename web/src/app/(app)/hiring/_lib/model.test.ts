import { describe, expect, it } from "vitest";
import { type AppRole, ENUM_VALUES, enumLabel } from "@/lib/enums";
import {
  fromCapacity,
  FUNNEL,
  type Interview,
  interviewWord,
  isMine,
  isOut,
  lastChange,
  moveNeeds,
  nextStep,
  openFor,
  owesFeedback,
  type RequisitionStatus,
  type Stage,
  STEPS,
  stageAge,
} from "./model";
import { candidateSchema, decideSchema, hiringErrorMessage } from "./schema";

const NOW = Date.parse("2027-01-06T06:00:00Z");
const interview = (over: Partial<Interview> = {}): Interview => ({
  interview_id: "i",
  candidate_id: "c",
  candidate_name: "Asha T407",
  requisition_id: "r",
  role_title: "Video editor",
  wanted_by: null,
  asked_at: "2027-01-01T06:00:00Z",
  meeting_id: "m",
  starts_at: "2027-01-06T05:00:00Z",
  ends_at: "2027-01-06T05:30:00Z",
  location: null,
  status: "scheduled",
  organizer_id: "talent",
  organizer_name: "Lokesh T.",
  can_open: true,
  version: "v",
  panel: [
    {
      person_id: "lead",
      name: "Isha T.",
      sent_at: null,
      recommendation: null,
      notes: null,
    },
    {
      person_id: "hr",
      name: "Kavya T.",
      sent_at: "2027-01-06T05:40:00Z",
      recommendation: "yes",
      notes: null,
    },
  ],
  ...over,
});

describe("stages", () => {
  it("the board has every stage a candidate moves through; the others are out", () => {
    expect([...STEPS, "rejected", "withdrawn"].sort()).toEqual(
      [...ENUM_VALUES.candidate_stage].sort(),
    );
    expect(ENUM_VALUES.candidate_stage.filter(isOut)).toEqual([
      "rejected",
      "withdrawn",
    ]);
  });
  it("asks why for an exit and a step back, not for a step forward or for coming back in", () => {
    expect(moveNeeds("submitted", "rejected").why).toBe(true);
    expect(moveNeeds("offer", "interview").why).toBe(true);
    expect(moveNeeds("submitted", "interview").why).toBe(false);
    expect(moveNeeds("rejected", "screened").why).toBe(false);
  });
  it("asks for a day where one is recorded", () => {
    expect(moveNeeds("submitted", "interview").day?.required).toBe(false);
    expect(moveNeeds("offer", "accepted").day).toEqual({
      label: "Joins on",
      required: true,
    });
    expect(moveNeeds("joined", "accepted").day).toBeNull();
    expect(moveNeeds("offer", "interview").day).toBeNull();
  });
  it("says how long, by Indian days", () => {
    const now = new Date(NOW);
    expect(stageAge("2027-01-05T18:00:00Z", now)).toBe("for 1 day");
    expect(stageAge("2027-01-05T19:00:00Z", now)).toBe("since today");
    expect(stageAge(null, now)).toBe("since a day not recorded");
  });
  it("a draft reads as waiting for approval", () => {
    expect(enumLabel("requisition_status", "draft")).toBe(
      "Waiting for approval",
    );
  });
});

it("the last change of what is asked for is the newest, whatever the order", () => {
  const event = (
    id: string,
    kind: "raised" | "changed" | "adjusted",
    at: string,
  ) => ({
    id,
    kind,
    at,
    person: null,
    to_status: null,
    details: null,
  });
  const rows = [
    event("a", "raised", "2027-01-01"),
    event("c", "changed", "2027-01-03"),
    event("b", "changed", "2027-01-02"),
    event("d", "adjusted", "2027-01-04"),
  ];
  expect(lastChange(rows)?.id).toBe("c");
  expect(lastChange(rows.slice(0, 1))).toBeNull();
});

describe("interviews", () => {
  it("in words", () => {
    expect(interviewWord(interview(), NOW)).toBe("Feedback: 1 of 2");
    expect(
      interviewWord(interview({ starts_at: "2027-01-07T05:00:00Z" }), NOW),
    ).toBe("Booked");
    expect(interviewWord(interview({ status: "waiting" }), NOW)).toBe(
      "To be booked",
    );
    expect(interviewWord(interview({ status: "cancelled" }), NOW)).toBe(
      "Cancelled",
    );
  });
  it("whose it is, and who still owes feedback", () => {
    expect(
      ["lead", "hr", "talent", "x"].map((p) => isMine(interview(), p)),
    ).toEqual([true, true, true, false]);
    expect(
      ["lead", "hr", "talent"].map((p) => owesFeedback(interview(), p)),
    ).toEqual([true, false, false]);
    expect(owesFeedback(interview({ status: "cancelled" }), "lead")).toBe(
      false,
    );
  });
});

it("a capacity alert fills in the department, the usual role and a count, never who", () => {
  expect(
    fromCapacity({
      department_id: "d",
      department_name: "Social media",
      people: 2,
      since: "2027-01-01T00:00:00Z",
      detail:
        "Open work has been above 120% of the weekly capacity for 2 weeks.",
      role_title: "Editor",
      waiting: 0,
    }),
  ).toEqual({
    department_id: "d",
    role_title: "Editor",
    reason:
      "Capacity alert for 2 people in Social media: Open work has been above 120% of the weekly capacity for 2 weeks.",
  });
});

describe("forms", () => {
  it("empty details are not recorded, never an empty text", () => {
    expect(
      candidateSchema.parse({
        name: " Asha ",
        email: " Asha@Example.test ",
        source: " ",
        owner_id: "",
        consent_on: "",
      }),
    ).toEqual({
      name: "Asha",
      email: "asha@example.test",
      source: null,
      owner_id: null,
      consent_on: null,
    });
  });
  it("a decline needs a reason", () => {
    const base = { id: "40700000-0000-4000-8000-000000000001", version: "v" };
    expect(
      decideSchema.safeParse({ ...base, to: "decline", note: " " }).success,
    ).toBe(false);
    expect(
      decideSchema.safeParse({ ...base, to: "approve", note: "" }).success,
    ).toBe(true);
  });
  it("only the database's fixed messages become text", () => {
    expect(
      hiringErrorMessage({
        code: "22023",
        message: "Reason: salary does not go in the panel; leave it out",
      }),
    ).toBe("Salary does not go in the panel. Leave it out.");
    expect(
      hiringErrorMessage({
        code: "XX000",
        message: "Asha at asha@example.test",
      }),
    ).toBe("The change could not be saved. Try again in a moment.");
  });
});

describe("the next step in a list", () => {
  const at = (stage: Stage, status: RequisitionStatus = "open") => ({
    stage,
    cleared_at: null,
    requisition: { id: "r", role_title: "Editor", status },
  });
  const steps = (role: AppRole, status?: RequisitionStatus) =>
    STEPS.map((stage) => nextStep(role, at(stage, status))?.to ?? null);

  // As private.next_stages has it (20261226070000_31_hiring.sql), the way forward only.
  it.each<[AppRole, (Stage | null)[]]>([
    ["founder", [...STEPS.slice(1), null]],
    ["business_head", [...STEPS.slice(1), null]],
    ["talent", [...STEPS.slice(1, 7), null, null]],
    ["team_lead", [...STEPS.slice(1, 5), null, null, null, null]],
    ["hr", [null, null, null, null, null, "accepted", "joined", null]],
    ["employee", STEPS.map(() => null)],
  ])("%s", (role, expected) => {
    expect(steps(role)).toEqual(expected);
  });

  it("on hold or filled: only an answer and a joining go on; cancelled: only a joining", () => {
    const late = [null, null, null, null, null, "accepted", "joined", null];
    expect(steps("founder", "on_hold")).toEqual(late);
    expect(steps("founder", "filled")).toEqual(late);
    expect(steps("founder", "cancelled")).toEqual([
      ...STEPS.slice(1, 7).map(() => null),
      "joined",
      null,
    ]);
  });

  it("none for who is out or cleared, and a step with a day asks for it", () => {
    expect(nextStep("founder", at("rejected"))).toBeNull();
    expect(
      nextStep("founder", { ...at("sourced"), cleared_at: "2027-01-01" }),
    ).toBeNull();
    expect(
      STEPS.map((stage) => nextStep("founder", at(stage))?.asks ?? null),
    ).toEqual([false, false, false, true, true, true, true, null]);
  });
});

it("every step stands in one column of the funnel, and nobody who is out", () => {
  expect(FUNNEL.flatMap((column) => column.stages)).toEqual(STEPS);
});

it("open for: from the approval to the closing, or to now", () => {
  const now = new Date("2027-01-10T06:00:00Z");
  const r = {
    status: "open" as RequisitionStatus,
    approved_at: "2027-01-02T06:00:00Z" as string | null,
    closed_at: null as string | null,
  };
  expect(openFor(r, now)).toBe("8 days");
  expect(
    openFor({ ...r, status: "filled", closed_at: "2027-01-03T06:00:00Z" }, now),
  ).toBe("1 day");
  expect(openFor({ ...r, status: "draft", approved_at: null }, now)).toBe(
    "Not approved yet",
  );
});
