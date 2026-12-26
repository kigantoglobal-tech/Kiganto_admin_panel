import { describe, expect, it } from "vitest";
import { APP_ROLES } from "@/lib/enums";
import {
  cancelLabel,
  daysText,
  type DirectoryRow,
  filterDirectory,
  type PolicyRow,
  policySummaries,
  responseText,
  shownStatus,
  weekdaysText,
  workingDaysText,
} from "./model";

const DEPT = { id: "d1", name: "Social media" };
const row = (over: Partial<DirectoryRow>): DirectoryRow => ({
  id: "p1",
  name: "Jai T.",
  fullName: "Jai Test",
  email: "jai.test@kigantoglobal.test",
  role: "employee",
  designation: "Designer",
  unit: null,
  department: DEPT,
  manager: null,
  status: "active",
  phone: null,
  location: null,
  ...over,
});
const ALL = { q: "", department: "", role: "", status: "" };

describe("filterDirectory", () => {
  const rows = [
    row({}),
    row({
      id: "p2",
      name: "Isha T.",
      fullName: "Isha Test",
      role: "team_lead",
    }),
    row({ id: "p3", name: "Gone T.", status: "exited" }),
    row({ id: "p4", name: "New T.", department: null, status: "onboarding" }),
  ];
  const ids = (over: Partial<typeof ALL>) =>
    filterDirectory(rows, { ...ALL, ...over }).map((r) => r.id);

  it("leaves out people who left unless they are asked for", () => {
    expect(ids({})).toEqual(["p1", "p2", "p4"]);
    expect(ids({ status: "exited" })).toEqual(["p3"]);
  });
  it("finds every word in the name, email or designation", () => {
    expect(ids({ q: "  TEST isha" })).toEqual(["p2"]);
    expect(ids({ q: "kigantoglobal designer" })).toEqual(["p1", "p2", "p4"]);
    expect(ids({ q: "nobody" })).toEqual([]);
  });
  it("combines the filters", () => {
    expect(ids({ department: "d1", role: "team_lead" })).toEqual(["p2"]);
    expect(ids({ department: "d1", status: "onboarding" })).toEqual([]);
  });
});

it("on notice and on leave are for HR, the Founder and the Business Head (S-4)", () => {
  const seen = (status: "notice" | "on_leave" | "exited" | "onboarding") =>
    APP_ROLES.filter((role) => shownStatus(status, role) === status);
  expect(seen("notice")).toEqual(["founder", "business_head", "hr"]);
  expect(seen("on_leave")).toEqual(["founder", "business_head", "hr"]);
  expect(shownStatus("notice", "team_lead")).toBe("active");
  expect(seen("exited")).toHaveLength(APP_ROLES.length);
  expect(seen("onboarding")).toHaveLength(APP_ROLES.length);
});

it("cancelLabel: one's own until it starts, then HR's, and never HR's own (Q-5)", () => {
  const today = "2027-01-05";
  const label = (
    status: "pending" | "approved" | "declined",
    from_date: string,
    own: boolean,
    hr: boolean,
  ) => cancelLabel({ status, from_date }, { own, hr, today });
  expect(label("pending", "2027-01-01", true, false)).toBe("Withdraw");
  expect(label("approved", "2027-01-06", true, false)).toBe("Cancel leave");
  expect(label("approved", today, true, false)).toBeNull();
  expect(label("approved", today, true, true)).toBeNull();
  expect(label("approved", "2027-01-01", false, true)).toBe("Cancel leave");
  expect(label("approved", "2027-01-06", false, false)).toBeNull();
  expect(label("declined", "2027-01-06", true, true)).toBeNull();
});

describe("words", () => {
  it("days and working days, with a missing count said", () => {
    expect(daysText("2027-01-04", "2027-01-04")).toMatch(/^Mon 4 Jan/);
    expect(daysText("2027-01-04", "2027-01-06")).toMatch(
      /^Mon 4 Jan.* to Wed 6 Jan/,
    );
    expect([1, 2, null].map(workingDaysText)).toEqual([
      "1 working day",
      "2 working days",
      "working days not known",
    ]);
    expect(weekdaysText([6, 1])).toBe("Mon, Sat");
    expect(weekdaysText(null)).toBe("Not recorded");
  });

  it("an HR request against its response time", () => {
    const now = new Date("2027-01-05T12:00:00Z");
    const due = "2027-01-05T10:00:00Z";
    const at = (
      status: "open" | "resolved" | "cancelled",
      due_at: string | null,
      resolved_at: string | null = null,
    ) => responseText({ status, due_at, resolved_at }, now);
    expect(at("open", due)).toEqual({ word: "Overdue", late: true });
    expect(at("open", "2027-01-06T10:00:00Z")).toEqual({
      word: "Answer due",
      late: false,
    });
    expect(at("open", null).word).toBe("No response time recorded");
    expect(at("resolved", due, due).word).toBe("Answered in time");
    expect(at("resolved", due, "2027-01-05T10:00:01Z")).toEqual({
      word: "Answered late",
      late: true,
    });
    expect(at("resolved", due).word).toBe("Answered, time not recorded");
    expect(at("cancelled", due)).toEqual({ word: "Withdrawn", late: false });
  });
});

it("policySummaries counts each policy and lists who has not, the longest wait first", () => {
  const p = (
    id: string,
    policy: string,
    assigned_on: string,
    acknowledged_at: string | null,
  ): PolicyRow => ({
    id,
    person: { id, name: id },
    policy,
    assigned_on,
    acknowledged_at,
  });
  const lines = policySummaries([
    p("b", "Leave policy", "2027-01-03", null),
    p("a", "leave POLICY", "2027-01-01", null),
    p("c", "Leave policy", "2027-01-02", "2027-01-04T00:00:00Z"),
    p("d", "Conduct", "2027-01-02", "2027-01-04T00:00:00Z"),
  ]);
  expect(
    lines.map((l) => [
      l.policy,
      l.assigned,
      l.acknowledged,
      l.waiting.map((w) => w.id),
    ]),
  ).toEqual([
    ["Conduct", 1, 1, []],
    ["Leave policy", 3, 1, ["a", "b"]],
  ]);
});
