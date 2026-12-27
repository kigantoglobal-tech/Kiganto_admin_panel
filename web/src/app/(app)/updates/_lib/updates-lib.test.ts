import { describe, expect, it } from "vitest";
import { APP_ROLES } from "@/lib/enums";
import {
  pickView,
  updatesViews,
  weeklyAccess,
  writesDailyUpdates,
} from "./access";
import {
  type BoardRow,
  cellName,
  cellText,
  groupBoard,
  STATUS_WORDS,
  summarise,
} from "./board";
import {
  addDays,
  dayRange,
  isIsoDay,
  isoWeekday,
  mondayOf,
  pickBoardStart,
  pickWorkDate,
} from "./dates";
import { updateErrorMessage } from "./errors";
import {
  dailyUpdateSchema,
  parseDeptFields,
  readDeptFields,
  weeklySummarySchema,
} from "./schema";
import { coveredWeek, dueRule, dueText, summaryLabel, weekText } from "./weeks";

function row(partial: Partial<BoardRow>): BoardRow {
  return {
    person_id: "p1",
    person_name: "Jai T.",
    department_id: "d1",
    department_name: "Social media",
    day: "2027-03-03",
    status: "missing",
    note: null,
    update_id: null,
    submitted_at: null,
    is_late: null,
    ...partial,
  };
}

describe("dates", () => {
  it("knows real days and weekdays", () => {
    expect(isIsoDay("2027-02-29")).toBe(false);
    expect(isIsoDay("2028-02-29")).toBe(true);
    expect(isIsoDay("2027-3-1")).toBe(false);
    expect(isoWeekday("2027-03-01")).toBe(1);
    expect(isoWeekday("2027-03-07")).toBe(7);
    expect(mondayOf("2027-03-07")).toBe("2027-03-01");
    expect(addDays("2027-02-28", 1)).toBe("2027-03-01");
    expect(dayRange("2027-02-27", "2027-03-01")).toEqual([
      "2027-02-27",
      "2027-02-28",
      "2027-03-01",
    ]);
  });

  it("never opens a future day or one too far back", () => {
    expect(pickWorkDate(undefined, "2027-03-03")).toBe("2027-03-03");
    expect(pickWorkDate("2027-03-04", "2027-03-03")).toBe("2027-03-03");
    expect(pickWorkDate("2027-03-01", "2027-03-03")).toBe("2027-03-01");
    expect(pickWorkDate("2026-12-01", "2027-03-03")).toBe("2027-03-03");
    expect(pickWorkDate("bad", "2027-03-03")).toBe("2027-03-03");
    expect(pickBoardStart(undefined, "2027-03-10")).toBe("2027-03-04");
    expect(pickBoardStart("2027-03-01", "2027-03-10")).toBe("2027-03-01");
    expect(pickBoardStart("2027-03-11", "2027-03-10")).toBe("2027-03-04");
  });
});

describe("board", () => {
  it("groups rows by person and keeps an unknown status as missing (G-10)", () => {
    const { days, people } = groupBoard([
      row({ day: "2027-03-03", status: "submitted", update_id: "u1" }),
      row({ day: "2027-03-02", status: "strange" }),
      row({ person_id: "p2", person_name: "Isha", day: "2027-03-02" }),
    ]);
    expect(days).toEqual(["2027-03-02", "2027-03-03"]);
    expect(people.map((p) => p.name)).toEqual(["Jai T.", "Isha"]);
    expect(people[0].cells.map((c) => c.status)).toEqual([
      "missing",
      "submitted",
    ]);
  });

  it("says missing as 'Update not submitted', never zero", () => {
    expect(STATUS_WORDS.missing).toBe("Update not submitted");
    const [cell] = groupBoard([row({})]).people[0].cells;
    expect(cellText(cell)).toEqual({
      main: "Update not submitted",
      detail: null,
    });
    expect(cellName("Jai T.", cell)).toBe(
      "Jai T., Wed 3 Mar 2027: Update not submitted",
    );
  });

  it("names a holiday and shows when an update came in (IST)", () => {
    const { people } = groupBoard([
      row({ day: "2027-03-01", status: "off", note: "Holi" }),
      row({
        day: "2027-03-02",
        status: "submitted",
        submitted_at: "2027-03-02T12:30:00Z",
      }),
      row({
        day: "2027-03-03",
        status: "late",
        submitted_at: "2027-03-04T04:00:00Z",
      }),
    ]);
    const [off, on, late] = people[0].cells.map(cellText);
    expect(off.main).toBe("Holi");
    expect(on).toEqual({ main: "Submitted", detail: "6:00 pm" });
    expect(late.main).toBe("Submitted late");
    expect(late.detail).toContain("9:30 am");
  });

  it("summarises the due days", () => {
    const { people } = groupBoard([
      row({ day: "2027-03-01", status: "submitted" }),
      row({ day: "2027-03-02", status: "late" }),
      row({ day: "2027-03-03", status: "missing" }),
      row({ day: "2027-03-04", status: "due" }),
    ]);
    expect(summarise(people)).toBe(
      "1 submitted, 1 late, 1 update not submitted, 1 due today",
    );
  });
});

describe("access", () => {
  // The same list as supabase/tests/triggers/daily_update_roles.test.sql: owes, writes, reminded and reported agree.
  it("every role that may owe an update opens its own; only the Portal Admin neither owes nor writes one", () => {
    for (const role of APP_ROLES)
      expect(updatesViews(role, true).includes("mine"), role).toBe(
        writesDailyUpdates(role),
      );
    expect(APP_ROLES.filter((role) => !writesDailyUpdates(role))).toEqual([
      "portal_admin",
    ]);
  });

  it("gives HR the status view, the line the team view, Portal Admin nothing", () => {
    expect(updatesViews("hr", false)).toEqual(["mine", "status"]);
    expect(updatesViews("team_lead", false)).toEqual(["mine", "team"]);
    expect(updatesViews("employee", false)).toEqual(["mine"]);
    expect(updatesViews("employee", true)).toEqual(["mine", "team"]);
    expect(updatesViews("finance", false)).toEqual(["mine"]);
    expect(updatesViews("portal_admin", true)).toEqual([]);
    expect(pickView("status", ["mine"], false)).toBe("mine");
    expect(pickView(undefined, ["mine", "team"], true)).toBe("team");
    expect(pickView(undefined, [], false)).toBeNull();
    expect(weeklyAccess("team_lead")).toBe(true);
    expect(weeklyAccess("hr")).toBe(false);
    expect(weeklyAccess("employee")).toBe(false);
  });
});

describe("daily update form", () => {
  const base = { work_date: "2027-03-03", intent: "submit" };

  it("needs completed, a blocker or No blocker, and tomorrow to submit", () => {
    const result = dailyUpdateSchema.safeParse(base);
    expect(result.success).toBe(false);
    const paths = result.error?.issues.map((i) => i.path[0]);
    expect(paths).toEqual(["completed", "blocker", "next_step"]);
    expect(
      dailyUpdateSchema.safeParse({ ...base, intent: "draft" }).success,
    ).toBe(true);
  });

  it("accepts a complete update and trims empty text to null", () => {
    const result = dailyUpdateSchema.parse({
      ...base,
      completed: " Captions done ",
      no_blocker: "on",
      next_step: "Reels",
      pending: "  ",
    });
    expect(result.completed).toBe("Captions done");
    expect(result.pending).toBeNull();
    expect(result.no_blocker).toBe(true);
  });

  it("refuses a blocker with No blocker ticked", () => {
    const result = dailyUpdateSchema.safeParse({
      ...base,
      completed: "x",
      next_step: "y",
      blocker: "Waiting on the client",
      no_blocker: "on",
    });
    expect(result.success).toBe(false);
  });

  it("reads department fields, leaving malformed ones out", () => {
    const fields = parseDeptFields([
      {
        code: "posts",
        label: "Posts published",
        type: "number",
        required: true,
      },
      { code: "Bad Code", label: "x" },
      "nonsense",
      { code: "tool", label: "Tool used" },
    ]);
    expect(fields.map((f) => f.code)).toEqual(["posts", "tool"]);
    expect(readDeptFields(fields, {}, "submit").errors).toEqual({
      "dept.posts": "Fill in posts published.",
    });
    expect(readDeptFields(fields, {}, "draft").errors).toEqual({});
    expect(
      readDeptFields(fields, { "dept.posts": "abc" }, "submit").errors,
    ).toEqual({ "dept.posts": "Posts published is a number." });
    expect(
      readDeptFields(
        fields,
        { "dept.posts": "4", "dept.tool": "Canva" },
        "submit",
      ).value,
    ).toEqual({ posts: 4, tool: "Canva" });
    expect(parseDeptFields(null)).toEqual([]);
  });
});

describe("weekly summary form", () => {
  const dept = "a0000000-0000-4000-8000-000000000099";

  it("starts on a Monday and needs the main sections to submit", () => {
    expect(
      weeklySummarySchema.safeParse({
        department_id: dept,
        week_start: "2027-03-02",
        intent: "draft",
      }).success,
    ).toBe(false);
    const result = weeklySummarySchema.safeParse({
      department_id: dept,
      week_start: "2027-03-01",
      intent: "submit",
    });
    expect(result.error?.issues.map((i) => i.path[0])).toEqual([
      "milestones",
      "deliverables",
      "next_priorities",
    ]);
  });
});

describe("errors", () => {
  it("turns the database's fixed messages into plain words, and nothing else", () => {
    expect(
      updateErrorMessage({
        code: "42501",
        message:
          "daily_updates.work_date: an update is submitted for today or an earlier day (IST)",
      }),
    ).toBe(
      "An update is submitted for today or an earlier day. Keep it as a draft until then.",
    );
    expect(
      updateErrorMessage({
        code: "42501",
        message:
          "daily_updates.work_date: a submitted update keeps its day (docs/02 daily updates)",
      }),
    ).toContain("its day stays the same");
    expect(
      updateErrorMessage(
        { code: "42501", message: "new row violates row-level security" },
        "summary",
      ),
    ).toBe("Only the department's Team Lead writes its weekly summary.");
    const unknown = updateErrorMessage({
      code: "XX000",
      message: "internal detail",
    });
    expect(unknown).not.toContain("internal detail");
  });
});

describe("weekly labels (QA-2)", () => {
  // week_start 2026-12-21 is the Monday the summary is due; it covers 14-20 Dec.
  const due = "2026-12-21T05:30:00Z"; // Mon 21 Dec, 11:00 am IST, as the board returns it

  it("names the week the summary covers, and shows the due time apart", () => {
    expect(coveredWeek("2026-12-21")).toBe("2026-12-14");
    // The year shows only outside the current year, so these match its start.
    expect(weekText("2026-12-21")).toMatch(/^Week of Mon 14 Dec( 2026)?$/);
    expect(dueText(due)).toMatch(/^Due Mon 21 Dec( 2026)?, 11:00 am$/);
    expect(dueText(due, true)).toMatch(/^due Mon 21 Dec( 2026)?, 11:00 am$/);
  });

  it("matches the remark label the database writes", () => {
    expect(summaryLabel("Social media", "2026-12-21")).toBe(
      "Social media · weekly summary, week of 14 Dec",
    );
    expect(summaryLabel("Social media", "2027-01-11")).toBe(
      "Social media · weekly summary, week of 04 Jan",
    );
  });

  it("reads the weekday and time from the database's due time", () => {
    expect(dueRule(due)).toBe("Monday 11:00 am");
    expect(dueRule("2027-03-16T04:30:00Z")).toBe("Tuesday 10:00 am");
  });
});
