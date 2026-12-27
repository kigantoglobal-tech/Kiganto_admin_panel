import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { HistoryRow, Import, Template } from "../_lib/contract";
import { readOutcome } from "./client-api";
import { ImportsWorkspace } from "./ImportsWorkspace";

// The page in the browser, with its own route handlers mocked at fetch (the
// route-handler boundary) and its Server Functions mocked.

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
const cancelImport = vi.fn();
const loadProblems = vi.fn();
vi.mock("../actions", () => ({
  cancelImport: (id: string) => cancelImport(id),
  loadProblems: (id: string) => loadProblems(id),
}));

const fetchMock = vi.fn();
const ME = "a0000000-0000-4000-8000-000000000011";
const NOW = "2026-12-23T06:00:00.000Z";
const SHEETS: Template[] = [
  {
    sheet: "people",
    order: 7,
    columns: ["work_email", "joined_on"],
    may_upload: true,
  },
  {
    sheet: "people_private",
    order: 8,
    columns: ["person_work_email"],
    may_upload: true,
  },
];
const BAD_CSV =
  "work_email,joined_on\r\none@kigantoglobal.test,2026-12-01\r\ntwo@kigantoglobal.test,01-12-2026\r\n";
const FIXED_CSV = BAD_CSV.replace("01-12-2026", "2026-12-01");

function importOf(overrides: Partial<Import>): Import {
  return {
    id: "d0000000-0000-4000-8000-000000000001",
    sheet: "people",
    file_name: "people.csv",
    status: "ready",
    rows_total: 2,
    rows_ok: 2,
    rows_error: 0,
    errors: [],
    applied_at: null,
    created_at: "2026-12-23T05:59:00Z",
    ...overrides,
  };
}

function answer(status: number, body: unknown) {
  return Promise.resolve(
    new Response(JSON.stringify(body), {
      status,
      headers: { "Content-Type": "application/json" },
    }),
  );
}

function renderWorkspace(history: HistoryRow[] = []) {
  return render(
    <ImportsWorkspace
      access="upload"
      sheets={SHEETS}
      history={history}
      meId={ME}
      now={NOW}
    />,
  );
}

function chooseFile(text: string, name = "people.csv") {
  fireEvent.change(screen.getByLabelText("CSV file"), {
    target: { files: [new File([text], name, { type: "text/csv" })] },
  });
}

function body(call: number) {
  return JSON.parse(
    (fetchMock.mock.calls[call][1] as RequestInit).body as string,
  );
}

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  refresh.mockReset();
  cancelImport.mockReset();
  loadProblems.mockReset();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("checking a file", () => {
  it("people_costs: explains monthly_cost_inr in rupees", () => {
    render(
      <ImportsWorkspace
        access="upload"
        sheets={[
          {
            sheet: "people_costs",
            order: 9,
            columns: [
              "person_work_email",
              "monthly_cost_inr",
              "effective_from",
            ],
            may_upload: true,
          },
        ]}
        history={[]}
        meId={ME}
        now={NOW}
      />,
    );
    expect(
      screen.getByText(/monthly_cost_inr is the full monthly cost/),
    ).toHaveTextContent("85000 is ₹85,000");
  });

  it("other sheets have no monthly cost note", () => {
    renderWorkspace();
    expect(screen.queryByText(/monthly_cost_inr is/)).toBeNull();
  });

  it("says contracts come first for the scoped brand member loaders (P1-T24 round 2, QA D3), and nobody else reads it", () => {
    renderWorkspace();
    expect(screen.queryByText(/add people only to brands/)).toBeNull();
    cleanup();
    render(
      <ImportsWorkspace
        access="upload"
        sheets={[
          {
            sheet: "brand_members",
            order: 14,
            columns: ["brand_slug"],
            may_upload: true,
          },
        ]}
        history={[]}
        meId={ME}
        now={NOW}
      />,
    );
    expect(
      screen.getByText(
        /add people only to brands that already have a contract/,
      ),
    ).toHaveTextContent(
      "until contracts are entered the Business Head loads brand_members.csv",
    );
  });

  it("asks for a file first", async () => {
    renderWorkspace();
    fireEvent.click(screen.getByRole("button", { name: "Check file" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Choose a CSV file to check.",
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("people.csv with 1 bad row shows its row and column, and says nothing was written", async () => {
    fetchMock.mockImplementation(() =>
      answer(200, {
        ok: true,
        import: importOf({
          status: "failed",
          rows_ok: 1,
          rows_error: 1,
          errors: [
            {
              row: 3,
              column: "joined_on",
              message: "must be a date as YYYY-MM-DD",
            },
          ],
        }),
      }),
    );
    renderWorkspace();
    chooseFile(BAD_CSV);
    fireEvent.click(screen.getByRole("button", { name: "Check file" }));

    expect(
      await screen.findByRole("heading", {
        name: "people.csv: nothing was written",
      }),
    ).toBeInTheDocument();
    expect(fetchMock.mock.calls[0][0]).toBe("/admin/imports/validate");
    expect(body(0)).toEqual({
      sheet: "people",
      file_name: "people.csv",
      csv: BAD_CSV,
    });
    expect(
      screen.getByText(/2 rows checked: 1 passed, 1 with problems/),
    ).toBeInTheDocument();
    const table = screen.getByRole("table", { name: "Problems in people.csv" });
    const cells = within(table)
      .getAllByRole("cell")
      .map((cell) => cell.textContent);
    expect(cells).toEqual(["3", "joined_on", "must be a date as YYYY-MM-DD"]);
    expect(screen.queryByRole("button", { name: /^Apply/ })).toBeNull();
    const download = screen.getAllByRole("link", {
      name: "Download problems as CSV",
    })[0];
    expect(download).toHaveAttribute("download", "people-problems.csv");
    expect(decodeURIComponent(download.getAttribute("href") ?? "")).toContain(
      '"3","joined_on","must be a date as YYYY-MM-DD"',
    );
    expect(refresh).toHaveBeenCalled();
  });

  it("the fixed file passes, and Apply sends the same text with the import id", async () => {
    const ready = importOf({});
    fetchMock
      .mockImplementationOnce(() => answer(200, { ok: true, import: ready }))
      .mockImplementationOnce(() =>
        answer(200, {
          ok: true,
          import: {
            ...ready,
            status: "applied",
            applied_at: "2026-12-23T06:00:30Z",
          },
        }),
      );
    renderWorkspace();
    fireEvent.change(screen.getByLabelText("Sheet"), {
      target: { value: "people" },
    });
    chooseFile(FIXED_CSV);
    fireEvent.click(screen.getByRole("button", { name: "Check file" }));
    expect(
      await screen.findByRole("heading", {
        name: "people.csv: every row passed the check",
      }),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Apply 2 rows" }));
    expect(
      await screen.findByRole("heading", {
        name: "people.csv: 2 rows written",
      }),
    ).toBeInTheDocument();
    expect(fetchMock.mock.calls[1][0]).toBe("/admin/imports/apply");
    expect(body(1)).toEqual({ import_id: ready.id, csv: FIXED_CSV });
    expect(
      screen.getByText(/Applied Wed 23 Dec, 11:30 am/),
    ).toBeInTheDocument();
  });

  it("a file that passed can carry a note: it is shown, and does not stop Apply", async () => {
    const note =
      "Contract KG-9: the monthly fee of its services does not add up to the monthly fee on the contract.";
    fetchMock.mockImplementation(() =>
      answer(200, {
        ok: true,
        import: importOf({
          errors: [{ row: null, column: null, message: note }],
        }),
      }),
    );
    renderWorkspace();
    chooseFile(FIXED_CSV);
    fireEvent.click(screen.getByRole("button", { name: "Check file" }));
    const notes = await screen.findByRole("list", {
      name: "Notes of the check",
    });
    expect(notes).toHaveTextContent(note);
    expect(screen.queryByText(/problem/)).toBeNull();
    expect(screen.getByRole("button", { name: "Apply 2 rows" })).toBeEnabled();
  });

  it.each([
    [
      429,
      { ok: false, error: "rate_limited", retryAfterSeconds: 598 },
      "Too many uploads in a short time",
      "Try again in 10 minutes.",
    ],
    [
      403,
      { ok: false, error: "sheet_not_allowed" },
      "Your role may not load this sheet",
      "load brands and brand members",
    ],
    [
      413,
      { ok: false, error: "file_too_large" },
      "The file is too large",
      "2,000 rows",
    ],
    [
      401,
      { ok: false, error: "signed_out" },
      "Your session has ended",
      "Sign in again",
    ],
    [
      503,
      { ok: false, error: "try_again" },
      "Your session could not be checked just now",
      "Try again in a moment.",
    ],
    [
      400,
      { ok: false, error: "unknown_sheet" },
      "That sheet is not an import template",
      "Pick a sheet",
    ],
  ])("HTTP %i shows its message", async (status, outcome, title, detail) => {
    fetchMock.mockImplementation(() => answer(status, outcome));
    renderWorkspace();
    chooseFile(FIXED_CSV);
    fireEvent.click(screen.getByRole("button", { name: "Check file" }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(title);
    expect(alert).toHaveTextContent(detail);
  });

  it("a redirect (the session ended) is not followed", async () => {
    fetchMock.mockImplementation(() =>
      Promise.resolve(
        new Response(null, { status: 307, headers: { Location: "/login" } }),
      ),
    );
    renderWorkspace();
    chooseFile(FIXED_CSV);
    fireEvent.click(screen.getByRole("button", { name: "Check file" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Your session has ended",
    );
    expect((fetchMock.mock.calls[0][1] as RequestInit).redirect).toBe("manual");
  });

  it("refuses a file over 4 MiB without sending it", async () => {
    renderWorkspace();
    const big = new File(["a".repeat(4 * 1024 * 1024 + 1)], "big.csv");
    fireEvent.change(screen.getByLabelText("CSV file"), {
      target: { files: [big] },
    });
    fireEvent.click(screen.getByRole("button", { name: "Check file" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "The file is too large",
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("applying", () => {
  it("409: the import can no longer be applied, with its status", async () => {
    const ready = importOf({});
    fetchMock
      .mockImplementationOnce(() => answer(200, { ok: true, import: ready }))
      .mockImplementationOnce(() =>
        answer(409, {
          ok: false,
          error: "import_not_ready",
          status: "cancelled",
        }),
      );
    renderWorkspace();
    chooseFile(FIXED_CSV);
    fireEvent.click(screen.getByRole("button", { name: "Check file" }));
    fireEvent.click(
      await screen.findByRole("button", { name: "Apply 2 rows" }),
    );
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("This import can no longer be applied");
    expect(alert).toHaveTextContent("It is now cancelled.");
  });

  it("409 file_changed: asks to check the file again", async () => {
    const ready = importOf({});
    fetchMock
      .mockImplementationOnce(() => answer(200, { ok: true, import: ready }))
      .mockImplementationOnce(() =>
        answer(409, { ok: false, error: "file_changed" }),
      );
    renderWorkspace();
    chooseFile(FIXED_CSV);
    fireEvent.click(screen.getByRole("button", { name: "Check file" }));
    fireEvent.click(
      await screen.findByRole("button", { name: "Apply 2 rows" }),
    );
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("This file is not the one you checked");
    expect(alert).toHaveTextContent("Check it again before applying.");
    expect(alert).toHaveTextContent("Nothing was written.");
  });

  it("502 outcome_unknown (import null since round 2) says the outcome is unknown", async () => {
    const ready = importOf({});
    fetchMock
      .mockImplementationOnce(() => answer(200, { ok: true, import: ready }))
      .mockImplementationOnce(() =>
        answer(502, { ok: false, error: "outcome_unknown" }),
      );
    renderWorkspace();
    chooseFile(FIXED_CSV);
    fireEvent.click(screen.getByRole("button", { name: "Check file" }));
    fireEvent.click(
      await screen.findByRole("button", { name: "Apply 2 rows" }),
    );
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(
      "We could not confirm whether the rows were written",
    );
    expect(alert).not.toHaveTextContent("Nothing was written");
    expect(alert).toHaveTextContent("applied or still ready");
  });

  it.each([
    [409, "import_busy", "Another import of yours is running"],
    [502, "apply_not_finished", "The apply did not finish"],
  ] as const)(
    "%i %s: nothing written, and the same checked file applies again",
    async (status, error, title) => {
      const ready = importOf({});
      const applied = importOf({
        status: "applied",
        applied_at: "2026-12-23T06:00:00Z",
      });
      fetchMock
        .mockImplementationOnce(() => answer(200, { ok: true, import: ready }))
        .mockImplementationOnce(() =>
          answer(status, { ok: false, error, import: ready }),
        )
        .mockImplementationOnce(() =>
          answer(200, { ok: true, import: applied }),
        );
      renderWorkspace([
        {
          ...ready,
          created_by: ME,
          creator: null,
          updated_at: ready.created_at,
        },
      ]);
      chooseFile(FIXED_CSV);
      fireEvent.click(screen.getByRole("button", { name: "Check file" }));
      fireEvent.click(
        await screen.findByRole("button", { name: "Apply 2 rows" }),
      );
      const alert = await screen.findByRole("alert");
      expect(alert).toHaveTextContent(title);
      expect(alert).toHaveTextContent("still ready");
      // Apply from the history sends the kept text again: no file picker.
      fireEvent.click(
        screen.getAllByRole("button", { name: `Apply ${ready.file_name}` })[0],
      );
      expect(
        await screen.findByRole("heading", { name: /2 rows written/ }),
      ).toBeInTheDocument();
      expect(body(2)).toEqual({ import_id: ready.id, csv: FIXED_CSV });
    },
  );
});

describe("history", () => {
  const row = (overrides: Partial<HistoryRow>): HistoryRow => ({
    id: "d0000000-0000-4000-8000-000000000009",
    sheet: "people",
    file_name: "old.csv",
    status: "ready",
    rows_total: 2,
    rows_ok: 2,
    rows_error: 0,
    applied_at: null,
    created_at: "2026-12-22T05:00:00Z",
    updated_at: "2026-12-22T05:00:00Z",
    created_by: ME,
    creator: { full_name: "Kavya Test", display_name: "Kavya T." },
    ...overrides,
  });

  it("shows status, counts, who and when, and applied_at in IST", () => {
    renderWorkspace([
      row({
        status: "applied",
        applied_at: "2026-12-22T06:30:00Z",
        created_by: "someone",
        creator: { full_name: "Nikhil Test", display_name: null },
      }),
    ]);
    const table = screen.getByRole("table", { name: "Imports, newest first" });
    expect(within(table).getAllByText("Applied")).toHaveLength(2); // header and chip
    expect(
      within(table).getByText("2 rows · 2 passed · 0 with problems"),
    ).toBeInTheDocument();
    expect(within(table).getByText("Tue 22 Dec, 12:00 pm")).toBeInTheDocument();
    expect(within(table).getByText("by Nikhil Test")).toBeInTheDocument();
    // Someone else's import: no actions.
    expect(
      within(table).queryByRole("button", { name: /Cancel|Apply/ }),
    ).toBeNull();
  });

  it("cancels the person's own import and refreshes", async () => {
    cancelImport.mockResolvedValue({ ok: true });
    renderWorkspace([row({ status: "failed", rows_ok: 1, rows_error: 1 })]);
    const table = screen.getByRole("table", { name: "Imports, newest first" });
    fireEvent.click(
      within(table).getByRole("button", { name: "Cancel old.csv" }),
    );
    expect(await screen.findByRole("status")).toHaveTextContent(
      "old.csv was cancelled. Nothing was written.",
    );
    expect(cancelImport).toHaveBeenCalledWith(
      "d0000000-0000-4000-8000-000000000009",
    );
    expect(refresh).toHaveBeenCalled();
  });

  it("says when an import can no longer be cancelled", async () => {
    cancelImport.mockResolvedValue({ ok: false, reason: "not_cancellable" });
    renderWorkspace([row({})]);
    const table = screen.getByRole("table", { name: "Imports, newest first" });
    fireEvent.click(
      within(table).getByRole("button", { name: "Cancel old.csv" }),
    );
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "can no longer be cancelled",
    );
  });

  it("opens a failed import's problems on request", async () => {
    loadProblems.mockResolvedValue({
      ok: true,
      problems: [
        {
          row: 2,
          column: "role",
          message: "people.role team_lead: needs the Founder",
        },
      ],
    });
    renderWorkspace([row({ status: "failed", rows_ok: 0, rows_error: 1 })]);
    const table = screen.getByRole("table", { name: "Imports, newest first" });
    fireEvent.click(
      within(table).getByRole("button", { name: "Show problems of old.csv" }),
    );
    await waitFor(() =>
      // The table view and the phone cards each hold it (CSS shows one).
      expect(
        screen.getAllByRole("table", { name: "Problems in old.csv" }),
      ).toHaveLength(2),
    );
    expect(loadProblems).toHaveBeenCalledWith(
      "d0000000-0000-4000-8000-000000000009",
    );
  });

  it("marks a validating import that has not moved for 5 minutes as stalled", () => {
    renderWorkspace([
      row({
        status: "validating",
        rows_total: null,
        rows_ok: null,
        rows_error: null,
        updated_at: "2026-12-23T05:00:00Z",
      }),
    ]);
    const table = screen.getByRole("table", { name: "Imports, newest first" });
    expect(within(table).getByText("Stalled")).toBeInTheDocument();
    expect(within(table).getByText("Not counted yet")).toBeInTheDocument();
  });

  it("Apply on a ready import after a reload asks for the same file", async () => {
    fetchMock.mockImplementation(() =>
      answer(200, {
        ok: true,
        import: importOf({
          id: "d0000000-0000-4000-8000-000000000009",
          file_name: "old.csv",
          status: "applied",
          applied_at: NOW,
        }),
      }),
    );
    const { container } = renderWorkspace([row({})]);
    const picker = container.querySelector<HTMLInputElement>(
      'input[type="file"][aria-hidden="true"]',
    );
    const click = vi
      .spyOn(picker!, "click")
      .mockImplementation(() => undefined);
    const table = screen.getByRole("table", { name: "Imports, newest first" });
    fireEvent.click(
      within(table).getByRole("button", { name: "Apply old.csv" }),
    );
    expect(click).toHaveBeenCalled();
    fireEvent.change(picker!, {
      target: {
        files: [new File([FIXED_CSV], "old.csv", { type: "text/csv" })],
      },
    });
    expect(
      await screen.findByRole("heading", { name: "old.csv: 2 rows written" }),
    ).toBeInTheDocument();
    expect(body(0)).toEqual({
      import_id: "d0000000-0000-4000-8000-000000000009",
      csv: FIXED_CSV,
    });
  });
});

describe("readOutcome", () => {
  it("shows nothing it did not expect", () => {
    expect(readOutcome({ ok: true, import: { id: 1 } })).toEqual({
      ok: false,
      error: "bad_response",
    });
    expect(readOutcome({ ok: false, error: "<script>" })).toEqual({
      ok: false,
      error: "bad_response",
    });
    expect(readOutcome("x")).toEqual({ ok: false, error: "bad_response" });
  });
});

describe("read-only roles", () => {
  it("the Founder sees the history without upload controls or actions", () => {
    render(
      <ImportsWorkspace
        access="read"
        sheets={[]}
        history={[
          {
            id: "d0000000-0000-4000-8000-000000000009",
            sheet: "payments",
            file_name: "p.csv",
            status: "ready",
            rows_total: 1,
            rows_ok: 1,
            rows_error: 0,
            applied_at: null,
            created_at: "2026-12-22T05:00:00Z",
            created_by: ME,
            creator: null,
          },
        ]}
        meId={ME}
        now={NOW}
      />,
    );
    expect(screen.queryByLabelText("Sheet")).toBeNull();
    expect(screen.queryByRole("button", { name: /Apply|Cancel/ })).toBeNull();
  });
});
