import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SheetStep } from "./SheetStep";
import {
  choiceForSave,
  choiceProblem,
  colLetter,
  headerPreview,
  isSheetLink,
  parseChoice,
  parseErrors,
  sheetStatusText,
  splitOptions,
  type TemplateColumn,
} from "./SheetStep.schema";

const loadSheetStep = vi.fn();
const saveSheetStep = vi.fn();
vi.mock("./SheetStep.actions", () => ({
  loadSheetStep: (input: unknown) => loadSheetStep(input),
  saveSheetStep: (input: unknown) => saveSheetStep(input),
}));

// Employee · Performance ads (docs/06): 11 columns. Fictional ids (G-13).
const ADS: TemplateColumn[] = [
  ["date", "Date", "date", true],
  ["brand", "Brand or project", "list", true],
  ["work", "What I did", "text", true],
  ["hours", "Hours", "number", false],
  ["blockers", "Blockers", "text", false],
  ["platform", "Platform", "list", true],
  ["campaign", "Campaign", "text", true],
  ["spend", "Spend", "money", true],
  ["results", "Results", "number", true],
  ["cpr", "Cost per result", "money", false],
  ["changes", "Changes made", "text", false],
].map(([col_key, label, col_type, required]) => ({
  col_key: col_key as string,
  label: label as string,
  col_type: col_type as TemplateColumn["col_type"],
  required: required as boolean,
  options: null,
}));
const SETUP = "f9220000-0000-4000-8000-000000000001";
const DEPT = "d0000000-0000-4000-8000-000000000003";

beforeEach(() => {
  loadSheetStep.mockReset();
  saveSheetStep.mockReset();
});
afterEach(cleanup);

describe("the column model", () => {
  it("previews the header: kept template columns, then HR's own", () => {
    const h = headerPreview(ADS, {
      off: ["cpr", "spend"],
      custom: [
        { label: "Leads", col_type: "number", required: false, options: null },
      ],
    });
    expect(h.map((c) => c.label)).toEqual([
      "Date",
      "Brand or project",
      "What I did",
      "Hours",
      "Blockers",
      "Platform",
      "Campaign",
      "Spend",
      "Results",
      "Changes made",
      "Leads",
    ]);
    expect(h).toHaveLength(11);
  });

  it("finds the problems the database refuses", () => {
    expect(choiceProblem(ADS, { off: ["spend"], custom: [] })).toBe(
      "Required columns cannot be turned off",
    );
    expect(
      choiceProblem(ADS, {
        off: [],
        custom: [
          { label: "spend", col_type: "money", required: false, options: null },
        ],
      }),
    ).toBe("Column names must be unique");
    expect(
      choiceProblem(ADS, {
        off: [],
        custom: [
          { label: "Mood", col_type: "list", required: false, options: [] },
        ],
      }),
    ).toBe("Add the choices of the list");
    expect(choiceProblem(ADS, { off: ["cpr"], custom: [] })).toBeNull();
  });

  it("reads and writes the stored choice safely", () => {
    expect(parseChoice(null)).toEqual({ off: [], custom: [] });
    expect(parseChoice({ off: "x" })).toEqual({ off: [], custom: [] });
    expect(choiceForSave({ off: [], custom: [] })).toBeNull();
    expect(
      choiceForSave({
        off: [],
        custom: [
          { label: "Notes", col_type: "text", required: false, options: ["a"] },
        ],
      })?.custom[0].options,
    ).toBeNull();
  });

  it("checks links, splits choices, names columns and statuses", () => {
    expect(
      isSheetLink(
        "https://docs.google.com/spreadsheets/d/fixtureFileAdsJoiner0000000001/edit",
      ),
    ).toBe(true);
    expect(isSheetLink("https://example.test/sheet")).toBe(false);
    expect(splitOptions("Meta, Google\nMeta\n ")).toEqual(["Meta", "Google"]);
    expect([colLetter(1), colLetter(12), colLetter(27)]).toEqual([
      "A",
      "L",
      "AA",
    ]);
    expect(sheetStatusText("pending", "joiner", false)).toBe(
      "Waiting for the person to make it at first sign-in",
    );
    expect(sheetStatusText("pending", "hr", true)).toBe(
      "Being made: ready within 15 minutes",
    );
    expect(
      parseErrors([
        { col_key: "spend", message: "x" },
        3,
        { col_key: "hours", message: "y", raw: "lots", extra: "dropped" },
      ]),
    ).toEqual([
      { col_key: "spend", message: "x" },
      { col_key: "hours", message: "y", raw: "lots" },
    ]);
  });
});

async function renderStep(setupBy: "hr" | "joiner" | "none" = "hr") {
  const onSetupBy = vi.fn();
  await act(async () => {
    render(
      <SheetStep
        setupId={SETUP}
        role="employee"
        departmentId={DEPT}
        setupBy={setupBy}
        onSetupBy={onSetupBy}
      />,
    );
  });
  return { onSetupBy };
}

describe("SheetStep", () => {
  it("shows the template's 11 columns, required ones locked on, and the header preview", async () => {
    loadSheetStep.mockResolvedValue({
      ok: true,
      template: { id: "t1", name: "Employee · Performance ads" },
      columns: ADS,
      link: "",
      choice: { off: [], custom: [] },
    });
    await renderStep();
    expect(loadSheetStep).toHaveBeenCalledWith({
      setupId: SETUP,
      role: "employee",
      departmentId: DEPT,
    });
    const spend = screen.getByRole("checkbox", { name: /Spend/ });
    expect(spend).toBeChecked();
    expect(spend).toBeDisabled();
    const preview = screen.getByRole("figure", { name: "Header row preview" });
    expect(within(preview).getAllByRole("columnheader")).toHaveLength(11);
    expect(screen.getByText(/The header row is locked/)).toBeInTheDocument();
  });

  it("turns an optional column off, adds one of HR's own and saves the choice", async () => {
    loadSheetStep.mockResolvedValue({
      ok: true,
      template: { id: "t1", name: "Employee · Performance ads" },
      columns: ADS,
      link: "",
      choice: { off: [], custom: [] },
    });
    saveSheetStep.mockResolvedValue({ ok: true });
    await renderStep();
    fireEvent.click(screen.getByRole("checkbox", { name: /Cost per result/ }));
    fireEvent.change(screen.getByLabelText("Column name"), {
      target: { value: "Client feedback" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add the column" }));
    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: "Save the sheet columns" }),
      );
    });
    expect(saveSheetStep).toHaveBeenCalledWith({
      setupId: SETUP,
      link: "",
      choice: {
        off: ["cpr"],
        custom: [
          {
            label: "Client feedback",
            col_type: "text",
            required: false,
            options: null,
          },
        ],
      },
    });
    expect(screen.getByText("Saved")).toBeInTheDocument();
  });

  it("a linked sheet needs a Google Sheets link before it saves", async () => {
    loadSheetStep.mockResolvedValue({
      ok: true,
      template: { id: "t1", name: "Employee · Performance ads" },
      columns: ADS,
      link: "",
      choice: { off: [], custom: [] },
    });
    await renderStep();
    fireEvent.click(
      screen.getByRole("radio", { name: "Link a sheet they already have" }),
    );
    fireEvent.change(screen.getByLabelText("Link to the Google Sheet"), {
      target: { value: "https://example.test/x" },
    });
    expect(
      screen.getByRole("button", { name: "Save the sheet columns" }),
    ).toBeDisabled();
    expect(screen.getByText(/Paste a Google Sheets link/)).toBeInTheDocument();
  });

  it("says when there is no template, and when no sheet is chosen", async () => {
    loadSheetStep.mockResolvedValue({
      ok: true,
      template: null,
      columns: [],
      link: "",
      choice: { off: [], custom: [] },
    });
    await renderStep();
    expect(screen.getByText(/no sheet template/)).toBeInTheDocument();
    cleanup();
    const { onSetupBy } = await renderStep("none");
    expect(
      screen.getByText(/No sheet\. Their daily update/),
    ).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("radio", { name: "The joiner, at first sign-in" }),
    );
    expect(onSetupBy).toHaveBeenCalledWith("joiner");
  });

  it("shows a load failure as a plain sentence", async () => {
    loadSheetStep.mockResolvedValue({
      ok: false,
      message: "The sheet template could not be loaded. Try again.",
    });
    await renderStep();
    expect(screen.getByRole("alert")).toHaveTextContent(
      "The sheet template could not be loaded",
    );
  });
});
