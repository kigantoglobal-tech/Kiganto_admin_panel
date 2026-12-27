import { describe, expect, it } from "vitest";
import {
  DAY_TEXT,
  groupWork,
  hoursText,
  pickRange,
  toHundredths,
  totalText,
  type WorkLineRow,
} from "./work";

// Fictional people and ids (G-13).
function row(partial: Partial<WorkLineRow>): WorkLineRow {
  return {
    person_id: "p1",
    person_name: "Jai T.",
    on_brand: true,
    day: "2027-03-03",
    status: "missing",
    line_id: null,
    task_id: null,
    task_key: null,
    task_title: null,
    task_hidden: false,
    hours: null,
    ...partial,
  };
}

describe("hours", () => {
  it("keeps hundredths exact and never turns a missing value into zero", () => {
    expect(toHundredths(2.5)).toBe(250);
    expect(toHundredths("1.25")).toBe(125);
    expect(toHundredths(null)).toBeNull();
    expect(toHundredths("")).toBeNull();
    expect(toHundredths(0.1 + 0.2)).toBe(30);
  });
  it("writes hours plainly", () => {
    expect(hoursText(250)).toBe("2.5 h");
    expect(hoursText(100)).toBe("1 h");
    expect(hoursText(25)).toBe("0.25 h");
    expect(hoursText(205)).toBe("2.05 h");
    expect(hoursText(0)).toBe("0 h");
  });
});

describe("groupWork", () => {
  const rows: WorkLineRow[] = [
    row({ day: "2027-03-01", status: "missing" }),
    row({
      day: "2027-03-02",
      status: "submitted",
      line_id: "l1",
      task_id: "t1",
      task_key: "KG-1001",
      task_title: "Draft the calendar",
      hours: 2.5,
    }),
    row({
      day: "2027-03-02",
      status: "submitted",
      line_id: "l2",
      task_hidden: true,
      hours: "1.00",
    }),
    row({ day: "2027-03-03", status: "submitted", line_id: "l3" }),
    row({
      person_id: "p2",
      person_name: "Farhan T.",
      on_brand: false,
      day: "2027-03-01",
      status: "not_on_brand",
    }),
    row({
      person_id: "p2",
      person_name: "Farhan T.",
      on_brand: false,
      day: "2027-03-02",
      status: "submitted",
      line_id: "l4",
      hours: 1.25,
    }),
    row({
      person_id: "p3",
      person_name: "Gone T.",
      on_brand: false,
      day: "2027-03-01",
      status: "not_on_brand",
    }),
  ];
  const people = groupWork(rows);

  it("groups by person in the database's order and drops people with nothing to show", () => {
    expect(people.map((p) => p.name)).toEqual(["Jai T.", "Farhan T."]);
  });
  it("keeps a missing day as a day, and every line under its day", () => {
    const jai = people[0];
    expect(jai.days.map((d) => [d.day, d.status, d.lines.length])).toEqual([
      ["2027-03-01", "missing", 0],
      ["2027-03-02", "submitted", 2],
      ["2027-03-03", "submitted", 1],
    ]);
    expect(jai.missingDays).toBe(1);
    expect(jai.days[1].lines[0].task).toEqual({
      id: "t1",
      key: "KG-1001",
      title: "Draft the calendar",
    });
    expect(jai.days[1].lines[1]).toMatchObject({
      task: null,
      taskHidden: true,
    });
  });
  it("totals only the hours given and counts the lines without hours", () => {
    const jai = people[0];
    expect(jai.totalHundredths).toBe(350);
    expect(jai.linesWithoutHours).toBe(1);
    expect(totalText(jai)).toBe(
      "3.5 h in 3 lines · 1 line without hours · 1 day not submitted",
    );
  });
  it("leaves out the days a non-member logged nothing to the brand", () => {
    const farhan = people[1];
    expect(farhan.days.map((d) => d.day)).toEqual(["2027-03-02"]);
    expect(totalText(farhan)).toBe("1.25 h in 1 line");
  });
  it("says so when there are lines but no hours, and when there are no lines", () => {
    const [onlyNoHours] = groupWork([
      row({ status: "submitted", line_id: "l9" }),
    ]);
    expect(totalText(onlyNoHours)).toBe("1 line, hours not given");
    const [none] = groupWork([row({ status: "missing" })]);
    expect(totalText(none)).toBe(
      "No lines for this brand · 1 day not submitted",
    );
  });
  it("words a missing day as missing, never as zero (G-10)", () => {
    expect(DAY_TEXT.missing).toBe("Update not submitted");
    expect(Object.values(DAY_TEXT).join(" ")).not.toMatch(/\b0\b|no work/i);
  });
});

describe("pickRange", () => {
  const today = "2027-03-10";
  it("defaults to the last 7 days, today included", () => {
    expect(pickRange(undefined, undefined, today)).toEqual({
      from: "2027-03-04",
      to: today,
      shortened: false,
    });
  });
  it("keeps a valid range", () => {
    expect(pickRange("2027-03-01", "2027-03-05", today)).toEqual({
      from: "2027-03-01",
      to: "2027-03-05",
      shortened: false,
    });
  });
  it("never ends after today and never starts after its end", () => {
    expect(pickRange("2027-03-01", "2027-04-01", today).to).toBe(today);
    expect(pickRange("2027-03-09", "2027-03-05", today)).toEqual({
      from: "2027-02-27",
      to: "2027-03-05",
      shortened: false,
    });
  });
  it("shortens a range over 31 days, keeping its end", () => {
    expect(pickRange("2027-01-01", "2027-03-10", today)).toEqual({
      from: "2027-02-08",
      to: "2027-03-10",
      shortened: true,
    });
    expect(pickRange("2027-02-08", "2027-03-10", today).shortened).toBe(false);
  });
  it("ignores values that are not days", () => {
    expect(pickRange("x", "2027-02-30", today).to).toBe(today);
  });
});
