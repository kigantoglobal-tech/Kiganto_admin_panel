import { describe, expect, it } from "vitest";
import { pressed, sortOf, sortRows, sortText } from "./sort";

const KEYS = ["code", "end"] as const;

describe("the order of a list", () => {
  it("takes only the columns of the page", () => {
    expect(sortOf("end", KEYS)).toEqual({ key: "end", down: false });
    expect(sortOf("-end", KEYS)).toEqual({ key: "end", down: true });
    for (const bad of [undefined, "", "-", "value", "--end", "end,code"])
      expect(sortOf(bad, KEYS)).toBeNull();
  });

  it("turns round on the second press, and starts again on another column", () => {
    const first = pressed("end", null);
    expect(sortText(first)).toBe("end");
    expect(sortText(pressed("end", first))).toBe("-end");
    expect(sortText(pressed("code", { key: "end", down: true }))).toBe("code");
  });

  it("keeps what is missing last, both ways", () => {
    const rows = [{ v: null }, { v: "b" }, { v: "a" }];
    const by = (down: boolean) =>
      sortRows(rows, { key: "end", down }, (row) => row.v).map((row) => row.v);
    expect(by(false)).toEqual(["a", "b", null]);
    expect(by(true)).toEqual(["b", "a", null]);
  });
});
