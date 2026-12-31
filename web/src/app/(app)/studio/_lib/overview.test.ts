import { describe, expect, it } from "vitest";
import {
  countOf,
  countPercent,
  countText,
  countTone,
  outputByService,
  type StudioLine,
  studioPackages,
} from "./overview";

const line = (id: string, change: Partial<StudioLine> = {}): StudioLine => ({
  id,
  brand_id: "b1",
  brand_slug: "one",
  brand_name: "One",
  service_code: "photography",
  service: "Photography",
  deliverable: id,
  unit: "photos",
  planned_qty: 10,
  total_qty: 4,
  behind: false,
  replaced: false,
  ...change,
});

describe("the month of Studio", () => {
  it("counts the plan of a replaced scope once, and the work on both", () => {
    const count = countOf([line("old", { replaced: true }), line("new")]);
    expect(count).toMatchObject({ planned: 10, delivered: 8 });
    expect(countText(count)).toBe("8/10");
  });

  it("says what is not known instead of 0", () => {
    const none = countOf([line("a", { total_qty: null })]);
    expect(countText(none)).toBe("Not counted yet, plan 10");
    expect(countPercent(none)).toBeNull();
    const loose = countOf([line("a", { planned_qty: null })]);
    expect(countText(loose)).toBe("4, no plan");
    expect(countPercent(loose)).toBeNull();
    // A real 0 stays a 0.
    expect(countText(countOf([line("a", { total_qty: 0 })]))).toBe("0/10");
  });

  it("takes behind from the database, and is done only at the plan", () => {
    expect(countTone(countOf([line("a", { behind: true })]))).toBe("attention");
    expect(countTone(countOf([line("a")]))).toBe("accent");
    expect(countTone(countOf([line("a", { total_qty: 10 })]))).toBe("ok");
  });

  it("never adds photos to videos (G-11)", () => {
    const out = outputByService([
      line("a"),
      line("b", { unit: " Photos ", brand_id: "b2" }),
      line("c", { unit: "videos" }),
      line("d", { service_code: "x", service: "Another" }),
    ]);
    expect(out.map((s) => [s.label, countText(s)])).toEqual([
      ["Another", "4/10"],
      ["Photography, photos", "8/20"],
      ["Photography, videos", "4/10"],
    ]);
  });

  it("puts brands behind plan first and names what they have not taken", () => {
    const services = [
      { code: "photography", name: "Photography" },
      { code: "design", name: "Design" },
      { code: "edit", name: "Editing" },
    ];
    const lines = [
      line("a"),
      line("b", { brand_id: "b2", brand_name: "Two", behind: true }),
    ];
    const taken = [{ brand_id: "b1", service_code: "design" }];
    const packages = studioPackages(lines, services, taken);
    expect(packages.map((p) => [p.name, p.notTaken])).toEqual([
      ["Two", ["Design", "Editing"]],
      ["One", ["Editing"]],
    ]);
    expect(studioPackages(lines, null, [])[0].notTaken).toBeNull();
  });
});
