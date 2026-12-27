import { describe, expect, it } from "vitest";
import {
  dayTotal,
  type LineDraft,
  lineFieldFor,
  lineHours,
  lineName,
  readLines,
  type TimeLine,
  toDrafts,
} from "./lines";

// Fictional records (G-13).
const T1 = "d0000000-0000-4000-8000-000000000001";
const T2 = "d0000000-0000-4000-8000-000000000002";
const B1 = "b0000000-0000-4000-8000-000000000001";
const line = (over: Partial<TimeLine>): TimeLine => ({
  id: "l1",
  task_id: null,
  brand_id: null,
  hours: null,
  task_key: null,
  task_title: null,
  brand_name: null,
  ...over,
});
const read = (...drafts: [string, string][]) =>
  readLines(
    JSON.stringify(
      drafts.map(([pick, hours], n) => ({ key: `new-${n + 1}`, pick, hours })),
    ),
  );

describe("the lines a form sends", () => {
  it("reads tasks, clients and hours, and leaves an empty line out", () => {
    expect(read([`task:${T1}`, "2.5"], ["", " "], [`brand:${B1}`, ""])).toEqual(
      {
        value: [
          { task_id: T1, hours: 2.5 },
          { brand_id: B1, hours: null },
        ],
        errors: {},
      },
    );
    expect(readLines("[]")).toEqual({ value: [], errors: {} });
  });

  it("names the line that is wrong", () => {
    const { errors } = read(
      ["", "2"],
      [`task:${T1}`, "0"],
      [`task:${T2}`, "1:30"],
      [`brand:${B1}`, "1.255"],
      [`task:${T1}`, "1"],
    );
    expect(Object.keys(errors)).toEqual([
      "lines.new-1",
      "lines.new-2",
      "lines.new-3",
      "lines.new-4",
      "lines.new-5",
    ]);
    expect(errors["lines.new-1"]).toBe("Choose a task or a client.");
    expect(errors["lines.new-3"]).toContain("for example 1.5");
    expect(errors["lines.new-5"]).toContain("twice");
  });

  it("holds a day to 24 hours, without rounding errors", () => {
    expect(read([`task:${T1}`, "23.9"], [`task:${T2}`, "0.1"]).errors).toEqual(
      {},
    );
    expect(read([`task:${T1}`, "20"], [`task:${T2}`, "4.25"]).errors).toEqual({
      lines: "These lines add up to 24.25 h. A day has 24.",
    });
  });

  it("never takes lines that did not arrive for no lines", () => {
    for (const sent of [undefined, "", "{}", '[{"pick":"task"}]', "[null]"])
      expect(readLines(sent).errors.lines, String(sent)).toContain(
        "did not arrive",
      );
  });

  it("finds the line the database refused", () => {
    const sent = JSON.stringify([
      { key: "a", pick: `task:${T1}`, hours: "1" },
      { key: "b", pick: `brand:${B1}`, hours: "" },
    ] satisfies LineDraft[]);
    expect(lineFieldFor(sent, B1)).toBe("lines.b");
    expect(lineFieldFor(sent, T2)).toBe("lines");
  });
});

describe("the lines a reader sees", () => {
  it("says what is missing, never 0", () => {
    expect(lineHours(line({}))).toBe("hours not given");
    expect(lineHours(line({ hours: "2.50" }))).toBe("2.5 h");
  });
  it("names a record, or says that it is not shared", () => {
    const task = { task_id: T1, brand_id: B1, brand_name: "Demo Foods" };
    expect(
      lineName(line({ ...task, task_key: "KG-1", task_title: "Captions" })),
    ).toBe("KG-1 · Captions (Demo Foods)");
    expect(lineName(line(task))).toBe(
      "A task not shared with you (Demo Foods)",
    );
    expect(lineName(line({ brand_id: B1, brand_name: "Demo Foods" }))).toBe(
      "Demo Foods",
    );
  });
  it("fills the form again with the same hours", () => {
    expect(
      toDrafts([line({ task_id: T1, brand_id: B1, hours: "2.50" })]),
    ).toEqual([{ key: "l1", pick: `task:${T1}`, hours: "2.5" }]);
    expect(
      dayTotal([
        { key: "a", pick: "", hours: "2.5" },
        { key: "b", pick: "", hours: "abc" },
      ]),
    ).toBe("2.5 h");
    expect(dayTotal([])).toBeNull();
  });
});
