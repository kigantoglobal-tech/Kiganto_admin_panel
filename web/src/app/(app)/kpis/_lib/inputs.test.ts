// @vitest-environment node
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { inputsOf } from "./inputs";
import generated from "./kpi-inputs.generated.json";

const spec = (file: string) =>
  JSON.parse(
    readFileSync(resolve(process.cwd(), "..", "spec", file), "utf8"),
  ) as unknown;

describe("what a KPI reads (spec/kpis.json)", () => {
  const kpis = spec("kpis.json") as { code: string; inputs: string[] }[];
  const { tables } = spec("schema.json") as {
    tables: { name: string; columns: { name: string; desc: string }[] }[];
  };

  it("is the spec's list: run python spec/spec.py after a change", () => {
    expect(generated.kpis).toEqual(
      Object.fromEntries(kpis.map((kpi) => [kpi.code, kpi.inputs])),
    );
    for (const [name, { meaning }] of Object.entries(generated.columns)) {
      const [table, column] = name.split(".");
      const found = tables
        .find((t) => t.name === table)
        ?.columns.find((c) => c.name === column);
      expect([name, meaning]).toEqual([name, found?.desc]);
    }
  });

  it("names the column, what it means and who fills it, for every KPI", () => {
    for (const { code, inputs } of kpis) {
      const list = inputsOf(code);
      expect([code, list.length]).toEqual([code, inputs.length]);
      for (const input of list) {
        expect(input.meaning, `${code} ${input.column}`).not.toBe("");
        expect(input.filledBy.length).toBeGreaterThan(0);
      }
    }
    expect(inputsOf("FND-02")).toContainEqual({
      table: "milestones",
      column: "due_on",
      meaning: "Due",
      filledBy: ["Team Lead (department head)"],
    });
    expect(inputsOf("NOPE-01")).toEqual([]);
  });
});
