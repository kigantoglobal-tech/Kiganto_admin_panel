import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SheetView } from "./SheetProgress.actions";
import { SheetProgress } from "./SheetProgress";

const loadSheetView = vi.fn();
const addSheetColumn = vi.fn();
const setSheetColumnOff = vi.fn();
const makeSheetNow = vi.fn();
vi.mock("./SheetProgress.actions", () => ({
  loadSheetView: (i: unknown) => loadSheetView(i),
  addSheetColumn: (i: unknown) => addSheetColumn(i),
  setSheetColumnOff: (i: unknown) => setSheetColumnOff(i),
  makeSheetNow: (i: unknown) => makeSheetNow(i),
}));

// Fictional (G-13).
const PERSON = "f9220000-0000-4000-8000-0000000000a1";
const col = (
  n: number,
  col_key: string,
  label: string,
  col_type: SheetView["columns"][number]["col_type"],
  required: boolean,
) => ({
  id: `c0000000-0000-4000-8000-0000000000${String(n).padStart(2, "0")}`,
  col_key,
  label,
  col_type,
  required,
  source: "template",
  sheet_col: n,
  archived: false,
});

const MADE: SheetView = {
  id: "f9220000-0000-4000-8000-00000000aaaa",
  status: "created",
  setup_by: "hr",
  url: "https://docs.google.com/spreadsheets/d/fixtureFileAdsJoiner0000000001/edit",
  linked: false,
  rows_synced: 2,
  rows_invalid: 1,
  last_synced_at: "2026-12-24T04:03:00Z",
  last_sync_error: null,
  make_requested_at: "2026-12-24T03:00:00Z",
  columns: [
    col(1, "date", "Date", "date", true),
    col(2, "work", "What I did", "text", true),
    col(3, "spend", "Spend", "money", true),
    col(4, "cpr", "Cost per result", "money", false),
  ],
  rows: [
    {
      id: "r3",
      sheet_row: 3,
      row_date: "2026-12-23",
      status: "invalid",
      // The real shape (sheets_ingest): a failing value is not in cells; what was typed is errors[].raw.
      cells: { date: "2026-12-23", work: "Paused two ad sets" },
      errors: [
        {
          col_key: "spend",
          message:
            "Not an amount in rupees: write digits, for example 4200 or 4,200",
          raw: "4,2k",
        },
      ],
      read_at: "2026-12-24T04:03:00Z",
    },
    {
      id: "r2",
      sheet_row: 2,
      row_date: "2026-12-23",
      status: "ok",
      cells: { date: "2026-12-23", work: "Launched", spend: 420000 },
      errors: [],
      read_at: "2026-12-24T04:03:00Z",
    },
  ],
};

beforeEach(() => {
  for (const f of [
    loadSheetView,
    addSheetColumn,
    setSheetColumnOff,
    makeSheetNow,
  ])
    f.mockReset();
});
afterEach(cleanup);

async function show(sheet: SheetView | null, canEdit = true, setupBy = "hr") {
  loadSheetView.mockResolvedValue({ ok: true, sheet });
  await act(async () => {
    render(
      <SheetProgress personId={PERSON} setupBy={setupBy} canEdit={canEdit} />,
    );
  });
}

describe("SheetProgress", () => {
  it("shows the link, the counts and 1 good row and 1 red cell with its reason", async () => {
    await show(MADE);
    expect(
      screen.getByRole("link", { name: /Open the Google Sheet/ }),
    ).toHaveAttribute("href", MADE.url);
    expect(
      screen.getByText(/2 rows read, 1 with red cells/),
    ).toBeInTheDocument();
    const rows = screen.getByRole("table", { name: /Rows read/ });
    const red = within(rows).getAllByRole("row")[1];
    expect(red).toHaveAttribute("data-row-status", "invalid");
    const cells = red.querySelectorAll("[data-cell-error]");
    expect(cells).toHaveLength(1);
    expect(cells[0]).toHaveTextContent("4,2k");
    expect(cells[0]).not.toHaveTextContent("empty");
    expect(cells[0]).toHaveTextContent("Not an amount in rupees");
    const good = within(rows).getAllByRole("row")[2];
    expect(good.querySelectorAll("[data-cell-error]")).toHaveLength(0);
    expect(good).toHaveTextContent("₹4,200");
  });

  it("HR adds a column: it goes to the database, then the view reloads", async () => {
    addSheetColumn.mockResolvedValue({ ok: true });
    await show(MADE);
    fireEvent.click(screen.getByRole("button", { name: "Add a column" }));
    const form = screen.getByRole("form", { name: "Add a column" });
    fireEvent.change(within(form).getByLabelText("Column name"), {
      target: { value: "Leads" },
    });
    fireEvent.change(within(form).getByLabelText("Type"), {
      target: { value: "number" },
    });
    await act(async () => {
      fireEvent.click(
        within(form).getByRole("button", { name: "Add the column" }),
      );
    });
    expect(addSheetColumn).toHaveBeenCalledWith({
      workSheetId: MADE.id,
      column: {
        label: "Leads",
        col_type: "number",
        required: false,
        options: null,
      },
    });
    expect(loadSheetView).toHaveBeenCalledTimes(2);
  });

  it("required columns have no off switch; an optional one does", async () => {
    setSheetColumnOff.mockResolvedValue({ ok: true });
    await show(MADE);
    expect(
      screen.queryByRole("button", { name: /Turn off the column Spend/ }),
    ).toBeNull();
    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", {
          name: "Turn off the column Cost per result",
        }),
      );
    });
    expect(setSheetColumnOff).toHaveBeenCalledWith({
      columnId: MADE.columns[3].id,
      off: true,
    });
  });

  it("without HR's rights: no add, no switches", async () => {
    await show(MADE, false);
    expect(screen.queryByRole("button", { name: "Add a column" })).toBeNull();
    expect(screen.queryByRole("button", { name: /Turn off/ })).toBeNull();
  });

  it("pending: HR can make it now; a refusal is shown as a sentence", async () => {
    makeSheetNow.mockResolvedValue({
      ok: false,
      message: "Only HR makes this sheet",
    });
    await show({
      ...MADE,
      status: "pending",
      make_requested_at: null,
      rows: [],
      url: null,
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Make it now" }));
    });
    expect(makeSheetNow).toHaveBeenCalledWith(PERSON);
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Only HR makes this sheet",
    );
    expect(
      screen.getByText("No rows yet: the sheet is not made."),
    ).toBeInTheDocument();
  });

  it("no sheet record, and a load failure", async () => {
    await show(null, true, "none");
    expect(
      screen.getByText("No sheet: they use the panel forms."),
    ).toBeInTheDocument();
    cleanup();
    loadSheetView.mockResolvedValue({
      ok: false,
      message: "The sheet could not be loaded. Try again.",
    });
    await act(async () => {
      render(<SheetProgress personId={PERSON} setupBy="hr" canEdit />);
    });
    expect(screen.getByRole("alert")).toHaveTextContent("could not be loaded");
  });
});
