import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type MySheetData, MySheetView } from "./MySheetCard";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
const createMySheet = vi.fn();
vi.mock("./MySheetCard.actions", () => ({
  createMySheet: () => createMySheet(),
}));
vi.mock("@/lib/auth/require-me", () => ({ requireMe: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));

// Fictional (G-13).
const DATA: MySheetData = {
  sheet: {
    id: "f9220000-0000-4000-8000-00000000aaaa",
    status: "created",
    setup_by: "hr",
    url: "https://docs.google.com/spreadsheets/d/fixtureFileAdsJoiner0000000001/edit",
    last_synced_at: "2026-12-24T04:03:00Z",
    rows_synced: 2,
    rows_invalid: 1,
    make_requested_at: "2026-12-24T03:00:00Z",
  },
  labels: { spend: "Spend" },
  red: [
    {
      id: "r3",
      sheet_row: 3,
      row_date: "2026-12-23",
      errors: [
        {
          col_key: "spend",
          message:
            "Not an amount in rupees: write digits, for example 4200 or 4,200",
          raw: "4,2k",
        },
      ],
    },
  ],
};

beforeEach(() => {
  refresh.mockReset();
  createMySheet.mockReset();
});
afterEach(cleanup);

describe("MySheetCard", () => {
  it("shows the person's link, the last read and the red cell to fix", () => {
    render(<MySheetView data={DATA} />);
    expect(
      screen.getByRole("region", { name: "My Google Sheet" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: /Open my Google Sheet/ }),
    ).toHaveAttribute("href", DATA.sheet.url);
    expect(screen.getByText(/1 row has a red cell/)).toBeInTheDocument();
    expect(
      screen.getByText(
        /Row 3 .*Spend: Not an amount in rupees.*you typed "4,2k"/,
      ),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Create my Google Sheet" }),
    ).toBeNull();
  });

  it("the joiner's own sheet: Create my Google Sheet asks for it", async () => {
    createMySheet.mockResolvedValue({ ok: true });
    render(
      <MySheetView
        data={{
          ...DATA,
          sheet: {
            ...DATA.sheet,
            status: "pending",
            setup_by: "joiner",
            url: null,
            make_requested_at: null,
            rows_invalid: 0,
          },
          red: [],
        }}
      />,
    );
    expect(
      screen.getByText(/Waiting for the person to make it/),
    ).toBeInTheDocument();
    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: "Create my Google Sheet" }),
      );
    });
    expect(createMySheet).toHaveBeenCalledTimes(1);
    expect(refresh).toHaveBeenCalled();
  });

  it("a link that is not a Google Sheets link is not drawn", () => {
    render(
      <MySheetView
        data={{ ...DATA, sheet: { ...DATA.sheet, url: "javascript:alert(1)" } }}
      />,
    );
    expect(screen.queryByRole("link")).toBeNull();
  });
});
