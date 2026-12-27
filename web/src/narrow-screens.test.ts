// @vitest-environment node
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// 375 px (docs/09 §3). jsdom has no layout, so e2e/a11y.spec.ts measures the
// pages in CI; here is what must stay in the source for it to hold.
const read = (path: string) => readFileSync(`src/${path}`, "utf8");

/** The value a base rule of globals.css sets, by selector and property. */
function baseRule(selector: string, property: string): string | undefined {
  const css = read("app/globals.css").replace(/\/\*[\s\S]*?\*\//g, "");
  for (const [, selectors, body] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (!selectors.split(",").some((s) => s.trim() === selector)) continue;
    const value = body
      .split(";")
      .map((line) => line.split(":").map((part) => part.trim()))
      .find(([name]) => name === property);
    if (value) return value[1];
  }
  return undefined;
}

describe("what cannot shrink by itself", () => {
  it("long names, codes and addresses break, but a table keeps its words", () => {
    expect(baseRule("body", "overflow-wrap")).toBe("anywhere");
    expect(baseRule("table", "overflow-wrap")).toBe("break-word");
  });

  it.each(["input", "select", "textarea"])(
    "a %s is never wider than its place",
    (control) => {
      expect(baseRule(control, "max-width")).toBe("100%");
    },
  );

  it("a fieldset may be narrower than what is in it", () => {
    expect(baseRule("fieldset", "min-width")).toBe("0");
  });
});

// A grid without columns has one of its content's width; grid-cols-1 has the
// width of the page.
describe.each([
  "tasks/[key]/page.tsx",
  "tasks/_components/TaskList.tsx",
  "tasks/_components/NewTaskForm.tsx",
  "projects/[code]/page.tsx",
  "decisions/[id]/page.tsx",
  "billing/[id]/page.tsx",
  "updates/page.tsx",
  "updates/weekly/page.tsx",
  "updates/_components/UpdateView.tsx",
  "admin/imports/_components/ImportsWorkspace.tsx",
  "brands/[slug]/_components/Deliverables.tsx",
])("%s", (page) => {
  it("names the columns of every grid for a phone", () => {
    const grids = [...read(`app/(app)/${page}`).matchAll(/"([^"]*)"/g)]
      .map(([, classes]) => classes.split(/\s+/))
      .filter((classes) => classes.includes("grid"));
    expect(grids.length).toBeGreaterThan(0);
    for (const classes of grids)
      expect(
        classes.some((c) => c.startsWith("grid-cols-")),
        classes.join(" "),
      ).toBe(true);
  });
});
