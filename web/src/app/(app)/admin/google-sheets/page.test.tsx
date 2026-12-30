import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { meFor } from "@/components/layout/testing";
import type { AppRole } from "@/lib/enums";
import type { SheetsData } from "./_lib/load";
import {
  fileState,
  lookError,
  type SheetFile,
  type SheetTab,
} from "./_lib/sheets";
import GoogleSheetsPage from "./page";

const requireMe = vi.fn();
vi.mock("@/lib/auth/require-me", () => ({ requireMe: () => requireMe() }));
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  useRouter: () => ({ refresh: vi.fn() }),
}));
let data: SheetsData;
vi.mock("./_lib/load", () => ({ loadSheets: async () => data }));
const calls = vi.fn();
const answer = vi.fn();
const action =
  (name: string) =>
  async (...args: unknown[]) => (calls(name, ...args), answer());
vi.mock("./actions", () => ({
  connectSheet: (...a: unknown[]) => action("connect")(...a),
  prepareSheet: (...a: unknown[]) => action("prepare")(...a),
  setTab: (...a: unknown[]) => action("set")(...a),
  startTab: (...a: unknown[]) => action("start")(...a),
  stopTab: (...a: unknown[]) => action("stop")(...a),
  lookNow: (...a: unknown[]) => action("look")(...a),
  disconnectSheet: (...a: unknown[]) => action("off")(...a),
  answerRow: (...a: unknown[]) => action("answer")(...a),
}));

const FILE: SheetFile = {
  id: "f0000000-0000-4000-8000-000000000001",
  file_id: "1FixtureFile",
  title: "Client work",
  status: "connected",
  error: null,
  fails: 0,
  last_ok_at: new Date().toISOString(),
  prepare: null,
  share_note: "Can edit: asha@example.test.",
  share_warning: null as string | null,
};
const TAB: SheetTab = {
  id: "b0000000-0000-4000-8000-000000000001",
  file_id: FILE.id,
  title: "client_issues",
  kind: "client_issues",
  department_id: null,
  person_id: null,
  status: "found",
  stopped_for: null,
  notes: {
    used: ["brand_slug", "summary"],
    unused: ["my_notes"],
    missing: ["severity"],
    may_add: [],
    problem: null,
  },
  preview: null,
  rows_total: 0,
  saved_at: null,
};
const kind = (name: string, private_to: string[] = []) => ({
  kind: name,
  place: 1,
  columns: ["brand_slug"],
  extras: ["status"],
  shown: [],
  private_to,
  book: (private_to.length > 0
    ? "private"
    : name === "payments"
      ? "money"
      : name === "people"
        ? "setup"
        : "daily") as "private" | "money" | "setup" | "daily",
});

function setUp(role: AppRole) {
  const me = meFor(role);
  requireMe.mockResolvedValue(me);
  data = {
    files: [FILE],
    tabs: [TAB],
    rows: [],
    counts: [],
    questions: [],
    kinds: [
      kind("client_issues"),
      kind("tasks"),
      kind("payments"),
      kind("people_private", ["hr"]),
    ],
    people: [
      { id: me.person.id, name: "Asha Test" },
      { id: "a0000000-0000-4000-8000-000000000099", name: "Bharat Test" },
    ],
    departments: [{ id: "d0000000-0000-4000-8000-000000000001", name: "SEO" }],
    address: "panel@fixture-project.iam.gserviceaccount.com",
  };
  return me.person.id;
}
const show = async () => render(await GoogleSheetsPage());

beforeEach(() => {
  calls.mockReset();
  answer.mockReset().mockResolvedValue({ ok: true });
});
afterEach(cleanup);

describe("/admin/google-sheets", () => {
  it("shows the address to share with, and sends the pasted link", async () => {
    setUp("portal_admin");
    await show();
    expect(
      screen.getByText("panel@fixture-project.iam.gserviceaccount.com"),
    ).toBeVisible();
    const link = screen.getByLabelText(/^Paste the link of the sheet/);
    fireEvent.change(link, { target: { value: "https://docs.google.com/x" } });
    fireEvent.click(screen.getByRole("button", { name: "Connect" }));
    await waitFor(() =>
      expect(calls).toHaveBeenCalledWith(
        "connect",
        "https://docs.google.com/x",
      ),
    );
    expect(await screen.findByRole("status")).toHaveTextContent(
      "The sheet is being looked at.",
    );
    expect(link).toHaveValue("");
  });

  it("keeps a refused link and says what the database says", async () => {
    setUp("founder");
    answer.mockResolvedValue({
      ok: false,
      message: "This is not the link of a Google Sheet.",
    });
    await show();
    const link = screen.getByLabelText(/^Paste the link of the sheet/);
    fireEvent.change(link, { target: { value: "my sheet" } });
    fireEvent.click(screen.getByRole("button", { name: "Connect" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "This is not the link of a Google Sheet.",
    );
    expect(link).toHaveValue("my sheet");
  });

  it("without a key says what is missing instead of a form", async () => {
    setUp("founder");
    data.address = null;
    data.files = [];
    await show();
    expect(screen.getByText("The Google key is not stored yet")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Connect" })).toBeNull();
    expect(screen.getByText("No sheet is connected")).toBeVisible();
  });

  it("chooses the kind and the person, and says what that means", async () => {
    const me = setUp("founder");
    await show();
    fireEvent.click(screen.getByRole("button", { name: "Use this tab" }));
    const form = within(
      screen.getByRole("form", { name: "Use the tab client_issues" }),
    );
    expect(form.getByText(/^Everybody who can edit the sheet/)).toBeVisible();
    fireEvent.change(form.getByLabelText("What the rows are"), {
      target: { value: "tasks" },
    });
    fireEvent.click(form.getByRole("button", { name: "Check the first rows" }));
    await waitFor(() =>
      expect(calls).toHaveBeenCalledWith("set", {
        tab: TAB.id,
        kind: "tasks",
        person: me,
        department: "",
      }),
    );
  });

  it("only the person a tab acts for can take it over", async () => {
    const me = setUp("founder");
    const preview = {
      rows: 40,
      checked: 20,
      ok: 19,
      problems: [
        { row: 3, status: "refused", text: "channel: must be one of" },
      ],
      leaders: [],
    };
    data.tabs = [{ ...TAB, status: "ready", person_id: me, preview }];
    await show();
    expect(screen.getByText("This tab acts for you.")).toBeVisible();
    expect(
      screen.getByText(
        "The first 20 of 40 rows were checked: 19 can be saved.",
      ),
    ).toBeVisible();
    expect(screen.getByText("channel: must be one of")).toBeVisible();
    expect(screen.getByText("my_notes")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Take over" }));
    await waitFor(() =>
      expect(calls).toHaveBeenCalledWith("start", TAB.id, null),
    );

    cleanup();
    data.tabs = [
      {
        ...TAB,
        status: "ready",
        person_id: "a0000000-0000-4000-8000-000000000099",
        preview,
      },
    ];
    await show();
    expect(screen.queryByRole("button", { name: "Take over" })).toBeNull();
    expect(
      screen.getByText(/^It acts for Bharat Test, so only they can start it/),
    ).toBeVisible();
  });

  it("lists the rows that are not saved, and why a tab stopped", async () => {
    const me = setUp("business_head");
    data.tabs = [
      { ...TAB, status: "live", person_id: me, rows_total: 12 },
      {
        ...TAB,
        id: "b0000000-0000-4000-8000-000000000002",
        title: "tasks",
        status: "stopped",
        stopped_for: 'The heading "title" is gone.',
      },
    ];
    data.rows = [
      {
        id: "a",
        tab_id: TAB.id,
        row_no: 4,
        status: "waiting",
        message: "brand_slug: no brand has this slug",
      },
    ];
    data.counts = [{ tab_id: TAB.id, open: 1, gone: 1 }];
    await show();
    expect(screen.getByText("1 row is not saved")).toBeVisible();
    expect(
      screen.getByText("brand_slug: no brand has this slug"),
    ).toBeVisible();
    expect(
      screen.getByText(/1 row is no longer in the sheet; the records stay/),
    ).toBeVisible();
    expect(screen.getByText('The heading "title" is gone.')).toBeVisible();
  });

  it("says that daily updates are written in the panel", async () => {
    setUp("founder");
    const problem =
      "Daily updates are written in the panel: everybody writes their own, under Daily update. This tab is not read.";
    data.tabs = [
      {
        ...TAB,
        title: "daily_updates",
        kind: null,
        notes: { ...TAB.notes!, problem },
      },
    ];
    await show();
    expect(screen.getByText(problem)).toBeVisible();
  });

  it("names everybody who would get a leading role, and starts only when confirmed", async () => {
    const me = setUp("founder");
    data.tabs = [
      {
        ...TAB,
        kind: "people",
        status: "ready",
        person_id: me,
        preview: {
          rows: 40,
          checked: 20,
          ok: 20,
          problems: [],
          leaders: [
            { row: 35, email: "new.hr@x.test", name: "New Hr", role: "hr" },
          ],
          leaders_key: "abc",
        },
      },
    ];
    await show();
    expect(
      screen.getAllByText("Can edit: asha@example.test.").length,
    ).toBeGreaterThan(0);
    expect(screen.getByText(/Row 35: New Hr, new\.hr@x\.test/)).toBeVisible();
    const start = screen.getByRole("button", { name: "Take over" });
    expect(start).toBeDisabled();
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(start);
    await waitFor(() =>
      expect(calls).toHaveBeenCalledWith("start", TAB.id, "abc"),
    );
  });

  it("says when whoever can open the file reads more there than in the panel", async () => {
    setUp("founder");
    data.files = [
      {
        ...FILE,
        share_warning:
          "invoices and the daily work of the team stand in one file.",
      },
    ];
    await show();
    expect(
      screen.getByText(/invoices and the daily work of the team/),
    ).toHaveAttribute("role", "alert");
  });

  it("lists who would lead or manage whom, and starts only when confirmed", async () => {
    const me = setUp("founder");
    const lead = { row: 4, email: "l@x.test", name: null, role: "lead" };
    data.tabs = [
      {
        ...TAB,
        kind: "departments",
        status: "ready",
        person_id: me,
        preview: {
          rows: 2,
          checked: 2,
          ok: 2,
          problems: [],
          leaders: [
            { ...lead, of: "seo" },
            { ...lead, row: 5, role: "manager", of: "r@x.test" },
          ],
          leaders_key: "k",
        },
      },
    ];
    await show();
    expect(screen.queryByText(/would get a leading role/)).toBeNull();
    expect(screen.getByText("Row 4: l@x.test leads seo")).toBeVisible();
    expect(
      screen.getByText("Row 5: r@x.test reports to l@x.test"),
    ).toBeVisible();
    expect(screen.getByRole("button", { name: "Take over" })).toBeDisabled();
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByRole("button", { name: "Take over" }));
    await waitFor(() =>
      expect(calls).toHaveBeenCalledWith("start", TAB.id, "k"),
    );
  });

  const plain = { near: false, said: false, cancelled: false };
  it("asks once which record a row is, and answers the question that was read", async () => {
    const me = setUp("founder");
    const row = "c0000000-0000-4000-8000-000000000001";
    const record = "c0000000-0000-4000-8000-000000000002";
    data.tabs = [{ ...TAB, kind: "payments", status: "live", person_id: me }];
    data.counts = [{ tab_id: TAB.id, open: 1, gone: 700 }];
    data.questions = [
      {
        id: row,
        tab_id: TAB.id,
        row_no: 7,
        says: "900 rupees, 2026-12-20",
        question: "q1",
        choices: [
          {
            record,
            row: 2,
            gone: true,
            ...plain,
            text: "500 rupees, 2026-12-01",
          },
          {
            record: "c0000000-0000-4000-8000-000000000003",
            row: 3,
            gone: true,
            ...plain,
            text: "700 rupees, 2026-12-02",
          },
        ],
        hidden: 0,
      },
    ];
    await show();
    expect(screen.getByText("900 rupees, 2026-12-20")).toBeVisible();
    expect(
      screen.getByText(/700 rows are no longer in the sheet/),
    ).toBeVisible();
    fireEvent.click(
      screen.getByRole("button", {
        name: "Row 7 is this one: 500 rupees, 2026-12-01",
      }),
    );
    await waitFor(() =>
      expect(calls).toHaveBeenCalledWith("answer", row, "q1", record),
    );
    const none = screen.getByRole("button", { name: "Row 7 is none of them" });
    await waitFor(() => expect(none).toBeEnabled());
    fireEvent.click(none);
    await waitFor(() =>
      expect(calls).toHaveBeenCalledWith("answer", row, "q1", null),
    );
  });

  it("says what is true about a record that another sheet or line has", async () => {
    const me = setUp("founder");
    const record = (n: number) => `c0000000-0000-4000-8000-00000000000${n}`;
    const choice = {
      row: null,
      gone: false,
      near: false,
      said: false,
      cancelled: false,
    };
    const question = {
      tab_id: TAB.id,
      says: "550 rupees",
      question: "q",
      hidden: 0,
    };
    data.tabs = [{ ...TAB, kind: "payments", status: "live", person_id: me }];
    data.counts = [{ tab_id: TAB.id, open: 3, gone: 0 }];
    data.questions = [
      {
        ...question,
        id: record(1),
        row_no: 2,
        choices: [
          { ...choice, record: record(4), near: true, text: "500 rupees" },
        ],
      },
      {
        ...question,
        id: record(2),
        row_no: 3,
        choices: [
          {
            ...choice,
            record: record(5),
            said: true,
            cancelled: true,
            text: "600 rupees",
          },
        ],
      },
      {
        ...question,
        id: record(3),
        row_no: 4,
        choices: [
          {
            ...choice,
            record: record(6),
            said: true,
            row: 9,
            text: "700 rupees",
          },
        ],
      },
    ];
    await show();
    expect(
      screen.getByText("600 rupees (cancelled in the panel)"),
    ).toBeVisible();
    expect(screen.getByText("700 rupees (row 9 has it now)")).toBeVisible();
    expect(
      screen.queryByRole("button", { name: /^Row [34] is this one/ }),
    ).toBeNull();
    fireEvent.click(
      screen.getByRole("button", { name: "Row 2 is this one: 500 rupees" }),
    );
    expect(
      await screen.findByText(/what differs stays as the panel has it/),
    ).toBeInTheDocument();
  });

  it("shows no record, and asks nothing, when the person may not see it", async () => {
    const me = setUp("team_lead");
    data.tabs = [{ ...TAB, kind: "tasks", status: "live", person_id: me }];
    data.counts = [{ tab_id: TAB.id, open: 1, gone: 0 }];
    data.questions = [
      {
        id: "c0000000-0000-4000-8000-000000000001",
        tab_id: TAB.id,
        row_no: 3,
        says: "Edit the reel, 2027-02-03",
        question: "q1",
        choices: [],
        hidden: 1,
      },
    ];
    await show();
    expect(screen.getByText(/you may not see that record/)).toBeVisible();
    expect(
      screen.queryByRole("button", { name: /^Row 3 is/ }),
    ).not.toBeInTheDocument();
  });

  it("makes tabs, but never one for private data", async () => {
    setUp("founder");
    await show();
    fireEvent.click(screen.getByRole("button", { name: "Make tabs for me" }));
    const form = within(screen.getByRole("form", { name: "Make tabs" }));
    expect(form.queryByLabelText("People private")).toBeNull();
    // Money stands in a file of its own, and this one has daily work.
    expect(form.queryByLabelText("Payments")).toBeNull();
    expect(
      form.queryByRole("option", { name: "Contracts and money" }),
    ).toBeNull();
    // It is in the sheet already.
    expect(form.queryByLabelText("Client issues")).toBeNull();
    fireEvent.click(form.getByLabelText("Tasks"));
    fireEvent.click(form.getByRole("button", { name: "Make them" }));
    await waitFor(() =>
      expect(calls).toHaveBeenCalledWith("prepare", FILE.id, ["tasks"]),
    );
  });

  it("somebody without a sheet has no access; with one they see it, and connect nothing", async () => {
    const me = setUp("hr");
    data.files = [];
    data.tabs = [];
    data.address = null;
    await show();
    expect(
      screen.getByText(/^You see one here|You see one here/),
    ).toBeVisible();
    cleanup();
    data.files = [FILE];
    data.tabs = [{ ...TAB, status: "live", person_id: me }];
    await show();
    expect(
      screen.queryByRole("region", { name: "Connect a sheet" }),
    ).toBeNull();
    expect(screen.queryByRole("button", { name: "Take off" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Stop" }));
    await waitFor(() => expect(calls).toHaveBeenCalledWith("stop", TAB.id));
  });

  it("a failed read is an error, never an empty list", async () => {
    setUp("founder");
    data.files = null;
    await show();
    expect(screen.getByText(/could not be loaded/)).toBeVisible();
    expect(screen.queryByText("No sheet is connected")).toBeNull();
  });
});

describe("the state of a file", () => {
  const now = new Date("2026-12-28T10:00:00Z");
  const at = (file: Partial<SheetFile>) =>
    fileState({ ...FILE, last_ok_at: "2026-12-28T09:59:00Z", ...file }, now);
  it("is live only while it is really read", () => {
    expect(at({}).label).toBe("Read live");
    expect(at({ last_ok_at: "2026-12-28T09:00:00Z" }).tone).toBe("critical");
    expect(at({ status: "looking", last_ok_at: null }).label).toBe(
      "Being looked at",
    );
    expect(at({ status: "failed", error: "http_403" }).label).toBe(
      "Cannot be read",
    );
  });
  it("says a code in words", () => {
    expect(lookError("http_403")).toContain("add the address above");
    expect(lookError("http_503")).toContain("Google had a fault");
    expect(lookError("something_new")).toContain("could not be read");
  });
});
