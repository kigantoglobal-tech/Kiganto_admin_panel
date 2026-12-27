// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  draftOf,
  draftRule,
  fieldErrors,
  itemsToStore,
  startOf,
  tasksOf,
  type TemplateInput,
  templateSchema,
} from "./template-schema";

const DEPT = "c0000000-0000-4000-8000-000000000001";
const task = (over = {}) => ({
  from: null,
  title: "Draft it",
  effort: "s" as const,
  offset: "0",
  reviewer: "",
  ...over,
});
const input = (over: Partial<TemplateInput> = {}): TemplateInput => ({
  id: null,
  seen: null,
  name: " Monthly report ",
  department: DEPT,
  service: "",
  when: "month",
  days: [],
  date: "25",
  tasks: [task()],
  ...over,
});
const errors = (over: Partial<TemplateInput>) => {
  const parsed = templateSchema.safeParse(input(over));
  return parsed.success ? {} : fieldErrors(parsed.error);
};

describe("what the form takes", () => {
  it("a whole template, trimmed", () => {
    expect(templateSchema.parse(input())).toMatchObject({
      name: "Monthly report",
      service: null,
      tasks: [{ title: "Draft it", offset: 0, reviewer: null }],
    });
  });

  it.each<[Partial<TemplateInput>, string, string]>([
    [{ name: " " }, "name", "Give it a name."],
    [{ department: "" }, "department", "Choose the department."],
    [{ when: "" as never }, "when", "Choose how often."],
    [{ when: "week" }, "days", "Choose at least one day."],
    [{ date: "" }, "date", "Choose the day of the month."],
    [{ date: "32" }, "date", "Choose the day of the month."],
    [{ date: "0" }, "date", "Choose the day of the month."],
    [{ when: "kept" }, "when", "Choose how often."],
    [{ tasks: [] }, "tasks", "Add at least one task."],
    [
      { tasks: Array.from({ length: 51 }, () => task()) },
      "tasks",
      "At most 50 tasks.",
    ],
    [
      { tasks: [task(), task({ title: "" })] },
      "tasks.1.title",
      "Say what the task is.",
    ],
    [
      { tasks: [task({ offset: "-1" })] },
      "tasks.0.offset",
      "Enter a whole number of days, 0 or more.",
    ],
  ])("%o is refused in plain words", (over, field, words) => {
    expect(errors(over)[field]).toBe(words);
  });

  it("the last day of the month is a day", () => {
    expect(errors({ date: "-1" })).toEqual({});
  });
});

describe("filled from a stored row", () => {
  const row = (recurrence: string | null, items: unknown = []) =>
    startOf({
      id: "t",
      name: "Report",
      department_id: DEPT,
      service_id: null,
      recurrence,
      items,
    });

  it("a rule the form can show becomes its fields, and is written back the same", () => {
    for (const rule of [
      "FREQ=DAILY",
      "FREQ=WEEKLY;BYDAY=MO,TH",
      "FREQ=MONTHLY;BYMONTHDAY=-1",
    ])
      expect(draftRule(draftOf(row(rule)), rule)).toBe(rule);
  });

  it("any other rule is kept word for word until another is chosen", () => {
    for (const rule of [
      "FREQ=MONTHLY;BYMONTHDAY=1,15",
      "FREQ=WEEKLY;INTERVAL=2;BYDAY=MO",
      "whatever",
    ]) {
      const draft = draftOf(row(rule));
      expect(draft.when).toBe("kept");
      expect(draftRule(draft, rule)).toBe(rule);
    }
    expect(draftOf(row(null)).when).toBe("");
  });

  it("tasks are read as the job reads them", () => {
    expect(
      tasksOf([
        { title: "" },
        5,
        {
          title: " QA trimmed ",
          effort: "zz",
          offset_days: "-3",
          reviewer_role: "team_lead",
        },
        { title: "Two", effort: "l", offset_days: 2 },
      ]),
    ).toEqual([
      {
        from: 2,
        title: "QA trimmed",
        effort: "s",
        offset: "0",
        reviewer: "team_lead",
      },
      { from: 3, title: "Two", effort: "l", offset: "2", reviewer: "" },
    ]);
    expect(tasksOf({ title: "no list" })).toEqual([]);
    // An empty template opens with one empty task to fill in.
    expect(draftOf(row(null)).tasks).toHaveLength(1);
  });
});

describe("the list that is stored", () => {
  const save = (tasks: ReturnType<typeof task>[], stored: unknown) =>
    itemsToStore(templateSchema.parse(input({ tasks })).tasks, stored);

  it("keeps places, what is no task, and what the form does not know", () => {
    const stored = [
      5,
      { title: "One", effort: "m", colour: "red" },
      { title: "" },
      { title: "Two", reviewer_role: "team_lead" },
    ];
    expect(
      save(
        [
          task({ from: 1, title: "One more", effort: "m" }),
          task({ from: 3, title: "Two" }),
          task({ title: "Three", offset: "2" }),
        ],
        stored,
      ),
    ).toEqual([
      5,
      { title: "One more", effort: "m", offset_days: 0, colour: "red" },
      { title: "" },
      { title: "Two", effort: "s", offset_days: 0 },
      { title: "Three", effort: "s", offset_days: 2 },
    ]);
  });

  it("a task taken out is gone; a new list is what was typed", () => {
    expect(
      save([task({ from: 1, title: "B" })], [{ title: "A" }, { title: "B" }]),
    ).toEqual([{ title: "B", effort: "s", offset_days: 0 }]);
    expect(save([task({ from: 7 })], null)).toHaveLength(1);
  });
});
