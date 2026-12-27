import { describe, expect, it } from "vitest";
import { dueChanged, istDateInput } from "./Composer";

describe("the reply-by field", () => {
  it("shows the default as its IST day", () => {
    expect(istDateInput("2026-12-23T20:00:00Z")).toBe("2026-12-24");
  });

  it("keeps the database default unless the day was changed, then the end of office hours, 7:30 pm IST, that day", () => {
    expect(dueChanged("2026-12-24", "2026-12-23T20:00:00Z")).toBeNull();
    expect(dueChanged("2026-12-26", "2026-12-23T20:00:00Z")).toBe(
      "2026-12-26T19:30:00+05:30",
    );
    expect(dueChanged("26/12/2026", null)).toBeNull();
  });
});
