import { describe, expect, it } from "vitest";
import {
  type IssueRow,
  isoToIstInput,
  issueErrorMessage,
  istInputToIso,
  keepsItsTime,
  closersText,
  movesOf,
  responseText,
  roundText,
  shortSummary,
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
  reopened_at: null,
  earlier_rounds: [],
  owner: null,
  department: null,
  updated_at: "2027-01-04T04:30:00.123456+00:00",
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
  it("says that an issue was already late when it was cancelled", () => {
    const at = (updated_at: string) =>
      responseText({ ...ISSUE, status: "cancelled", updated_at }, NOW);
    expect(at("2027-01-04T06:31:00Z")).toEqual({
      text: "Cancelled before an answer, late: it was due Mon 4 Jan, 12:00 pm",
      late: true,
    });
    expect(at("2027-01-04T06:29:00Z").text).toBe("Cancelled before an answer");
  });
  it("does not call one cancelled in time late, however long ago", () => {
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
    // Answered in an earlier round: it is resolved, never cancelled.
    const reopened = {
      ...ISSUE,
      earlier_rounds: [
        {
          opened_at: ISSUE.raised_on,
          due_at: ISSUE.due_at,
          responded_at: "2027-01-04T05:30:00Z",
          resolved_at: "2027-01-04T06:00:00Z",
          status: "resolved" as const,
        },
      ],
    };
    expect(movesOf(reopened)).toEqual(["responded", "resolved"]);
    expect(movesOf({ ...reopened, status: "responded" })).toEqual(["resolved"]);
    expect(movesOf({ ...reopened, status: "resolved" })).toEqual(["open"]);
    expect(movesOf({ ...ISSUE, status: "cancelled" })).toEqual(["open"]);
  });
});

describe("keepsItsTime", () => {
  it("is true only for a cancelled issue nobody ever answered", () => {
    const answered = {
      opened_at: ISSUE.raised_on,
      due_at: ISSUE.due_at,
      responded_at: "2027-01-04T05:30:00Z",
      resolved_at: null,
      status: "resolved" as const,
    };
    const cancelled = { ...ISSUE, status: "cancelled" as const };
    expect(keepsItsTime(cancelled)).toBe(true);
    expect(keepsItsTime({ ...cancelled, earlier_rounds: [answered] })).toBe(
      false,
    );
    expect(keepsItsTime({ ...ISSUE, status: "resolved" })).toBe(false);
  });
});

describe("roundText", () => {
  it("keeps the first answer and says whether it was in time", () => {
    const round = {
      opened_at: ISSUE.raised_on,
      due_at: ISSUE.due_at,
      responded_at: "2027-01-04T05:30:00Z",
      resolved_at: "2027-01-04T06:00:00Z",
      status: "resolved" as const,
    };
    expect(roundText(round, true, NOW)).toBe(
      "Raised Mon 4 Jan, 10:00 am. Answered Mon 4 Jan, 11:00 am, in time. Resolved Mon 4 Jan, 11:30 am",
    );
    expect(
      roundText(
        {
          ...round,
          responded_at: null,
          resolved_at: null,
          status: "cancelled",
        },
        false,
        NOW,
      ),
    ).toBe("Reopened Mon 4 Jan, 10:00 am. Cancelled before an answer");
  });
});

describe("closersText", () => {
  it("names the Account Manager when there is one", () => {
    expect(closersText("Harish T.")).toContain("Account Manager (Harish T.)");
    expect(closersText(null)).toContain("the brand's Account Manager");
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

describe("shortSummary", () => {
  it("keeps a short text, cuts a long one and joins the lines", () => {
    expect(shortSummary("Wrong price\nin the post ")).toBe(
      "Wrong price in the post",
    );
    expect(shortSummary("x".repeat(60))).toBe("x".repeat(60));
    expect(shortSummary("x".repeat(61))).toBe(`${"x".repeat(59)}…`);
  });
});

describe("issueErrorMessage", () => {
  it.each([
    "The time to answer has passed, so this change cannot give the issue more time",
    "Change the severity or the time it was raised first, then the status",
    "The issue was reopened, so the time it was raised stays as it was",
  ])("says it plainly: %s", (message) => {
    expect(issueErrorMessage({ code: "22023", message })).toBe(`${message}.`);
  });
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
