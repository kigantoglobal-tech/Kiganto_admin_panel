// @vitest-environment node
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { addDays } from "@/app/(app)/updates/_lib/dates";
import {
  dueDay,
  nextDates,
  recurrenceText,
  rhythmOf,
  ruleOf,
  shownInForm,
  type Works,
} from "./recurrence";

// The page shows the next dates of recurring work. The job that makes the
// tasks is SQL (tasks.create_recurring), and nobody signed in may ask it, so
// recurrence.ts says the same again. These are the job's own test cases:
// supabase/tests/triggers/work_tasks.test.sql and qa_p1t14_probes.test.sql.
const MON_TO_SAT: Works = { weekdays: [1, 2, 3, 4, 5, 6], holidays: new Set() };

/** What the job makes in one night: the dates of 8 days, today included. */
const made = (rule: string, today: string, works = MON_TO_SAT) =>
  nextDates(rule, today, works, 100).filter((day) => day <= addDays(today, 7));

describe("the same dates as the job", () => {
  it.each([
    ["FREQ=MONTHLY;BYMONTHDAY=5", ["2027-03-05"]],
    ["FREQ=WEEKLY;BYDAY=MO", ["2027-03-01", "2027-03-08"]],
    ["FREQ=WEEKLY;INTERVAL=2;BYDAY=MO", []],
    [
      "FREQ=DAILY",
      [
        "2027-03-01",
        "2027-03-02",
        "2027-03-03",
        "2027-03-04",
        "2027-03-05",
        "2027-03-06",
        "2027-03-08",
      ],
    ],
  ])("on 1 March 2027: %s", (rule, dates) => {
    expect(made(rule, "2027-03-01")).toEqual(dates);
  });

  it.each([
    ["FREQ=MONTHLY;BYMONTHDAY=-1", ["2027-02-28"]],
    ["FREQ=WEEKLY;BYDAY=SA,SU", ["2027-02-27", "2027-02-28"]],
    ["rrule:freq=weekly;byday=we", ["2027-02-24", "2027-03-03"]],
    ["FREQ=DAILY;BYDAY=MO", []],
    ["FREQ=DAILY;COUNT=3", []],
    ["FREQ=WEEKLY;BYDAY=TU", ["2027-03-02"]],
  ])("on 24 February 2027: %s", (rule, dates) => {
    expect(made(rule, "2027-02-24")).toEqual(dates);
  });

  it("due: so many working days later, and never on a day off", () => {
    // The 5th is a Friday; two working days later is Monday the 8th.
    expect(dueDay("2027-03-05", 2, MON_TO_SAT)).toBe("2027-03-08");
    expect(dueDay("2027-02-27", 0, MON_TO_SAT)).toBe("2027-02-27");
    expect(dueDay("2027-02-28", 0, MON_TO_SAT)).toBe("2027-03-01");
    // From a day off the count starts with the next working day.
    expect(dueDay("2027-02-28", 1, MON_TO_SAT)).toBe("2027-03-01");
    expect(
      dueDay("2027-02-28", 0, {
        weekdays: [1, 2, 3, 4, 5],
        holidays: new Set(["2027-03-01"]),
      }),
    ).toBe("2027-03-02");
  });

  it("a holiday stops a daily task, not a weekly or monthly one", () => {
    const works = { ...MON_TO_SAT, holidays: new Set(["2027-03-01"]) };
    expect(made("FREQ=DAILY", "2027-03-01", works)[0]).toBe("2027-03-02");
    expect(made("FREQ=WEEKLY;BYDAY=MO", "2027-03-01", works)[0]).toBe(
      "2027-03-01",
    );
    expect(nextDates("FREQ=MONTHLY;BYMONTHDAY=1", "2027-03-01", works)[0]).toBe(
      "2027-03-01",
    );
  });

  it("a month without the day is left out; the last day never is", () => {
    expect(
      nextDates("FREQ=MONTHLY;BYMONTHDAY=31", "2027-02-01", MON_TO_SAT),
    ).toEqual(["2027-03-31", "2027-05-31", "2027-07-31"]);
    expect(
      nextDates("FREQ=MONTHLY;BYMONTHDAY=-1", "2028-02-01", MON_TO_SAT),
    ).toEqual(["2028-02-29", "2028-03-31", "2028-04-30"]);
  });

  it("the job is still the one this was written from", () => {
    // Red: tasks.create_recurring changed. Compare it with recurrence.ts, then
    // put the new value here.
    const dir = resolve(__dirname, "../../../../../../supabase/migrations");
    const texts = readdirSync(dir)
      .sort()
      .flatMap((file) => {
        const sql = readFileSync(join(dir, file), "utf8").replaceAll(
          "\r\n",
          "\n",
        );
        const at = sql.indexOf(
          "create or replace function tasks.create_recurring(",
        );
        return at < 0 ? [] : [sql.slice(at, sql.indexOf("\nend $$;", at))];
      });
    expect(
      createHash("sha256")
        .update(texts.at(-1) ?? "")
        .digest("hex")
        .slice(0, 16),
    ).toBe("8fcc2bc5b79ea6ea");
  });
});

describe("the rule in words, and back", () => {
  it.each([
    [null, "Not repeated: no days are set"],
    ["  ", "Not repeated: no days are set"],
    ["FREQ=DAILY", "Every working day"],
    ["RRULE:FREQ=WEEKLY;BYDAY=MO", "Every Monday"],
    ["freq=weekly;byday=FR,MO,WE", "Every Monday, Wednesday and Friday"],
    ["FREQ=MONTHLY;BYMONTHDAY=25", "Day 25 of every month"],
    ["FREQ=MONTHLY;BYMONTHDAY=1,15", "Days 1 and 15 of every month"],
    ["FREQ=MONTHLY;BYMONTHDAY=-1", "The last day of every month"],
    ["FREQ=YEARLY", 'Not repeated: the rule "FREQ=YEARLY" is not understood'],
    ["FREQ=WEEKLY", 'Not repeated: the rule "FREQ=WEEKLY" is not understood'],
    // The job forgives no space inside.
    [
      "FREQ=WEEKLY; BYDAY=MO",
      'Not repeated: the rule "FREQ=WEEKLY; BYDAY=MO" is not understood',
    ],
    [
      "FREQ=MONTHLY;BYMONTHDAY=32",
      'Not repeated: the rule "FREQ=MONTHLY;BYMONTHDAY=32" is not understood',
    ],
  ])("%s: %s", (rule, words) => {
    expect(recurrenceText(rule)).toBe(words);
  });

  it("the form shows only what it can write back", () => {
    for (const rule of [
      "FREQ=DAILY",
      "FREQ=WEEKLY;BYDAY=MO,TH",
      "FREQ=MONTHLY;BYMONTHDAY=31",
      "FREQ=MONTHLY;BYMONTHDAY=-1",
    ]) {
      const rhythm = shownInForm(rule);
      expect(rhythm && ruleOf(rhythm), rule).toBe(rule);
    }
    for (const rule of [
      "FREQ=MONTHLY;BYMONTHDAY=1,15",
      "FREQ=MONTHLY;BYMONTHDAY=1;BYDAY=MO",
      "FREQ=WEEKLY;INTERVAL=2;BYDAY=MO",
      "",
      null,
    ])
      expect(shownInForm(rule), String(rule)).toBeNull();
    // Two days of the month: readable, though the form has no field for them.
    expect(rhythmOf("FREQ=MONTHLY;BYMONTHDAY=1,15")).not.toBeNull();
    expect(ruleOf({ every: "week", days: ["SU", "MO"] })).toBe(
      "FREQ=WEEKLY;BYDAY=MO,SU",
    );
  });
});
