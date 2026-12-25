import { describe, expect, it } from "vitest";
import {
  type IssueRow,
  isoToIstInput,
  issueErrorMessage,
  istInputToIso,
  mayWriteIssues,
  movesOf,
  responseText,
  wasReopened,
} from "./IssuesModel";

const NOW = new Date("2027-01-04T06:30:00Z"); // Mon 4 Jan, 12:00 pm IST
const ISSUE: IssueRow = {
  id: "i1",
  summary: "Post went out with the wrong price",
  channel: "call",
  severity: "critical",
  status: "open",
  raised_on: "2027-01-04T04:30:00+00:00",
  due_at: "2027-01-04T06:30:00+00:00",
  responded_at: null,
  resolved_at: null,
  owner: null,
  department: null,
};

describe("responseText", () => {
  it("shows the due time, and lateness only after it", () => {
    expect(responseText(ISSUE, NOW)).toEqual({
      text: "Answer due Mon 4 Jan, 12:00 pm",
      late: false,
    });
    expect(responseText(ISSUE, new Date(NOW.getTime() + 60_000))).toEqual({
      text: "Not answered, was due Mon 4 Jan, 12:00 pm",
      late: true,
    });
  });
  it("says when the response time is missing (G-10)", () => {
    expect(responseText({ ...ISSUE, due_at: null }, NOW).text).toBe(
      "Response time not set",
    );
    expect(
      responseText(
        { ...ISSUE, due_at: null, responded_at: "2027-01-04T05:30:00Z" },
        NOW,
      ),
    ).toEqual({
      text: "Answered Mon 4 Jan, 11:00 am, response time not set",
      late: false,
    });
  });
  it("tells an answer in time from a late one", () => {
    const answered = (at: string) =>
      responseText({ ...ISSUE, status: "resolved", responded_at: at }, NOW);
    expect(answered("2027-01-04T06:30:00Z")).toEqual({
      text: "Answered Mon 4 Jan, 12:00 pm, in time",
      late: false,
    });
    expect(answered("2027-01-04T07:30:00Z")).toEqual({
      text: "Answered Mon 4 Jan, 1:00 pm, late: it was due Mon 4 Jan, 12:00 pm",
      late: true,
    });
  });
  it("does not call a cancelled issue late", () => {
    expect(
      responseText(
        { ...ISSUE, status: "cancelled" },
        new Date("2027-02-01T00:00:00Z"),
      ).late,
    ).toBe(false);
  });
});

describe("movesOf", () => {
  it("offers what the database accepts", () => {
    expect(movesOf(ISSUE)).toEqual(["responded", "resolved", "cancelled"]);
    const reopened = { ...ISSUE, responded_at: "2027-01-04T05:30:00Z" };
    expect(movesOf(reopened)).toEqual(["responded", "resolved"]);
    expect(wasReopened(reopened)).toBe(true);
    expect(movesOf({ ...reopened, status: "responded" })).toEqual(["resolved"]);
    expect(movesOf({ ...reopened, status: "resolved" })).toEqual(["open"]);
    expect(movesOf({ ...ISSUE, status: "cancelled" })).toEqual(["open"]);
  });
});

describe("mayWriteIssues", () => {
  it("is for the brand's writers (docs/04 §3)", () => {
    for (const role of ["founder", "business_head", "sales_head"] as const) {
      expect(mayWriteIssues({ role, id: "a" }, "b")).toBe(true);
    }
    expect(mayWriteIssues({ role: "account_manager", id: "a" }, "a")).toBe(
      true,
    );
    expect(mayWriteIssues({ role: "account_manager", id: "a" }, "b")).toBe(
      false,
    );
    expect(mayWriteIssues({ role: "team_lead", id: "a" }, "a")).toBe(false);
  });
});

describe("India time in datetime-local fields", () => {
  it("goes both ways", () => {
    expect(istInputToIso("2027-01-04T00:15")).toBe("2027-01-03T18:45:00.000Z");
    expect(isoToIstInput(new Date("2027-01-03T18:45:00Z"))).toBe(
      "2027-01-04T00:15",
    );
  });
  it.each(["", "2027-01-04", "2027-02-31T10:00", "2027-01-04T24:00", "x"])(
    "refuses %j",
    (value) => {
      expect(istInputToIso(value)).toBeNull();
    },
  );
});

describe("issueErrorMessage", () => {
  it("passes on only the database's own sentences (G-06)", () => {
    expect(
      issueErrorMessage({
        code: "22023",
        message: "This issue is closed; reopen it before changing it",
      }),
    ).toBe("This issue is closed; reopen it before changing it.");
    expect(
      issueErrorMessage({ code: "42501", message: "policy on client_issues" }),
    ).toBe("You cannot make this change.");
    expect(issueErrorMessage({ code: "XX000", message: "secret" })).toBe(
      "The issue could not be saved. Try again in a moment.",
    );
  });
});
