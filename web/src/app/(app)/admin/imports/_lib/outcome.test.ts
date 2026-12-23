import { describe, expect, it } from "vitest";
import { canCancel, isStalled } from "./contract";
import { outcomeFromAnswer, templatesFromAnswer } from "./outcome";

const IMPORT = {
  id: "d0000000-0000-4000-8000-000000000001",
  sheet: "people",
  file_name: "people.csv",
  status: "failed",
  rows_total: 2,
  rows_ok: 1,
  rows_error: 1,
  errors: [
    { row: 3, column: "joined_on", message: "must be a date as YYYY-MM-DD" },
  ],
  applied_at: null,
  created_at: "2026-12-23T05:00:00.000000+00:00",
};

describe("outcomeFromAnswer: 200", () => {
  it("reads the import with its row problems", () => {
    expect(outcomeFromAnswer(200, { import: IMPORT })).toEqual({
      ok: true,
      import: IMPORT,
    });
  });

  it("reads errors: null as no problems", () => {
    const outcome = outcomeFromAnswer(200, {
      import: { ...IMPORT, status: "ready", errors: null },
    });
    expect(outcome.ok && outcome.import.errors).toBeNull();
  });

  it("never guesses an answer of another shape", () => {
    expect(outcomeFromAnswer(200, { import: { id: "x" } })).toEqual({
      ok: false,
      error: "bad_response",
    });
    expect(outcomeFromAnswer(200, null)).toEqual({
      ok: false,
      error: "bad_response",
    });
    expect(
      outcomeFromAnswer(200, { import: { ...IMPORT, status: "done" } }),
    ).toEqual({ ok: false, error: "bad_response" });
  });
});

describe("outcomeFromAnswer: every error in the contract", () => {
  it.each([
    [400, "bad_request"],
    [400, "unknown_sheet"],
    [403, "sheet_not_allowed"],
    [403, "not_uploader"],
    [404, "import_not_found"],
    [404, "not_found"],
    [405, "method_not_allowed"],
    [413, "file_too_large"],
    [503, "try_again"],
    [500, "internal"],
  ] as const)("%i %s", (status, error) => {
    expect(
      outcomeFromAnswer(status, { error, message: "As the function says." }),
    ).toEqual({ ok: false, error });
  });

  it("401 is unauthorized whatever the body (the gateway answers first)", () => {
    expect(outcomeFromAnswer(401, { msg: "Invalid JWT" })).toEqual({
      ok: false,
      error: "unauthorized",
    });
    expect(outcomeFromAnswer(401, null)).toEqual({
      ok: false,
      error: "unauthorized",
    });
  });

  it("409 keeps the import's status", () => {
    expect(
      outcomeFromAnswer(409, {
        error: "import_not_ready",
        status: "applied",
        message: "Only an import whose check passed ...",
      }),
    ).toEqual({ ok: false, error: "import_not_ready", status: "applied" });
  });

  it("409 drops a status that is not an import status", () => {
    expect(
      outcomeFromAnswer(409, { error: "import_not_ready", status: "gone" }),
    ).toEqual({ ok: false, error: "import_not_ready" });
  });

  it("409 file_changed is kept (round 2: the file differs from the checked one)", () => {
    expect(
      outcomeFromAnswer(409, { error: "file_changed", message: "x" }),
    ).toEqual({ ok: false, error: "file_changed" });
  });

  it("429 keeps retry_after_seconds", () => {
    expect(
      outcomeFromAnswer(429, {
        error: "rate_limited",
        retry_after_seconds: 598,
        message: "Too many uploads. Try again in 598 seconds.",
      }),
    ).toEqual({ ok: false, error: "rate_limited", retryAfterSeconds: 598 });
  });

  it("502 outcome_unknown with import null (round 2) has no import", () => {
    expect(
      outcomeFromAnswer(502, {
        error: "outcome_unknown",
        message: "x",
        import: null,
      }),
    ).toEqual({ ok: false, error: "outcome_unknown" });
  });

  it("409 import_busy and 502 apply_not_finished are kept (round 2)", () => {
    expect(
      outcomeFromAnswer(409, { error: "import_busy", message: "x" }),
    ).toEqual({ ok: false, error: "import_busy" });
    expect(
      outcomeFromAnswer(502, { error: "apply_not_finished", import: null }),
    ).toEqual({ ok: false, error: "apply_not_finished" });
    expect(
      outcomeFromAnswer(502, { error: "apply_not_finished", import: IMPORT }),
    ).toEqual({ ok: false, error: "apply_not_finished", import: IMPORT });
  });

  it("502 outcome_unknown keeps the import as recorded", () => {
    const stalled = {
      ...IMPORT,
      status: "validating",
      rows_total: null,
      rows_ok: null,
      rows_error: null,
      errors: [{ row: null, column: null, message: "outcome unknown" }],
    };
    expect(
      outcomeFromAnswer(502, { error: "outcome_unknown", import: stalled }),
    ).toEqual({ ok: false, error: "outcome_unknown", import: stalled });
  });

  it("an unknown code or body is bad_response, or internal for a 5xx", () => {
    expect(outcomeFromAnswer(418, { error: "teapot" })).toEqual({
      ok: false,
      error: "bad_response",
    });
    expect(outcomeFromAnswer(504, "<html>")).toEqual({
      ok: false,
      error: "internal",
    });
  });
});

describe("templatesFromAnswer", () => {
  it("sorts the sheets in load order", () => {
    expect(
      templatesFromAnswer(200, {
        sheets: [
          {
            sheet: "payments",
            order: 25,
            columns: ["invoice_id"],
            may_upload: true,
          },
          {
            sheet: "invoices",
            order: 24,
            columns: ["brand_slug"],
            may_upload: true,
          },
        ],
        max_rows: 2000,
        max_csv_chars: 2000000,
      })?.map((item) => item.sheet),
    ).toEqual(["invoices", "payments"]);
  });

  it("is null for an error or another shape", () => {
    expect(templatesFromAnswer(401, { error: "unauthorized" })).toBeNull();
    expect(
      templatesFromAnswer(200, { sheets: [{ sheet: "People" }] }),
    ).toBeNull();
  });
});

describe("states", () => {
  const now = new Date("2026-12-23T06:00:00Z");

  it("a validating import that has not moved for 5 minutes is stalled", () => {
    expect(
      isStalled(
        { status: "validating", created_at: "2026-12-23T05:54:00Z" },
        now,
      ),
    ).toBe(true);
    expect(
      isStalled(
        { status: "validating", created_at: "2026-12-23T05:58:00Z" },
        now,
      ),
    ).toBe(false);
    // An apply claims an old import: updated_at says it is moving.
    expect(
      isStalled(
        {
          status: "validating",
          created_at: "2026-12-20T05:00:00Z",
          updated_at: "2026-12-23T05:59:30Z",
        },
        now,
      ),
    ).toBe(false);
    expect(
      isStalled({ status: "failed", created_at: "2026-12-20T05:00:00Z" }, now),
    ).toBe(false);
  });

  it("cancel is offered from validating, ready and failed only", () => {
    expect(
      (["validating", "ready", "failed", "applied", "cancelled"] as const).map(
        canCancel,
      ),
    ).toEqual([true, true, true, false, false]);
  });
});
