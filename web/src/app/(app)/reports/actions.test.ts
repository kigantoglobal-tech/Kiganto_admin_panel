import { beforeEach, describe, expect, it, vi } from "vitest";

const requireMe = vi.fn(async () => ({ role: "account_manager" }));
vi.mock("@/lib/auth/require-me", () => ({ requireMe: () => requireMe() }));
const revalidatePath = vi.hoisted(() => vi.fn());
vi.mock("next/cache", () => ({ revalidatePath }));

let answer: { data: unknown; error: unknown };
const rpc = vi.fn();
const steps: unknown[][] = [];
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    rpc: async (name: string, args: unknown) => {
      rpc(name, args);
      return answer;
    },
    from: (table: string) => {
      const query: Record<string, unknown> = {};
      for (const step of ["select", "eq", "in", "gte", "lte", "order", "limit"])
        query[step] = (...args: unknown[]) => {
          steps.push([table, step, ...args]);
          return query;
        };
      query.then = (resolve: (v: unknown) => unknown) =>
        Promise.resolve(answer).then(resolve);
      return query;
    },
  }),
}));

const { approveReport, refreshReport, reopenReport, saveSummary, sendReport } =
  await import("./actions");
const { loadReports } = await import("./_lib/data");
const { readData, statusWords } = await import("./_lib/model");

const ID = "58000000-0000-4000-8000-000000000001";
const SEEN = "2026-12-02T00:41:00.123456+00:00";
const form = (values: Record<string, string>) => {
  const data = new FormData();
  for (const [k, v] of Object.entries(values)) data.set(k, v);
  return data;
};

beforeEach(() => {
  answer = { data: { saved: true }, error: null };
  rpc.mockClear();
  revalidatePath.mockClear();
  requireMe.mockClear();
  steps.length = 0;
});

describe("saveSummary", () => {
  it("sends the text, and the text the page last had", async () => {
    const input = { id: ID, summary: "Mine\nline 2", was: "Old" };
    expect(await saveSummary(input)).toEqual({ saved: true });
    expect(rpc).toHaveBeenCalledWith("save_client_report_summary", {
      p_report_id: ID,
      p_summary: "Mine\nline 2",
      p_was: "Old",
    });
    // No refresh: it would run through the page every few seconds.
    expect(revalidatePath).not.toHaveBeenCalled();
    expect(requireMe).toHaveBeenCalled();
  });

  it("hands back the newer text, a refusal that is final, and a failure that is not", async () => {
    const input = { id: ID, summary: "Mine", was: "Old" };
    answer = { data: { saved: false, summary: "Theirs" }, error: null };
    expect(await saveSummary(input)).toEqual({ saved: false, newer: "Theirs" });
    answer = {
      data: null,
      error: { code: "22023", message: "This report is not a draft any more" },
    };
    expect(await saveSummary(input)).toMatchObject({ final: true });
    answer = { data: null, error: { code: "57014", message: "secret text" } };
    const failed = await saveSummary(input);
    expect(failed).toMatchObject({ final: false });
    expect(JSON.stringify(failed)).not.toContain("secret");
  });

  it("asks the database nothing for a made-up id or a text that is too long", async () => {
    await saveSummary({ id: "x", summary: "", was: "" });
    await saveSummary({ id: ID, summary: "a".repeat(10_001), was: "" });
    expect(rpc).not.toHaveBeenCalled();
  });
});

describe("the buttons", () => {
  it("approves the numbers and the text that were shown", async () => {
    // A form sends line breaks as \r\n; the stored text has \n.
    const state = await approveReport(
      {},
      form({ id: ID, seen: SEEN, summary: "Line 1\r\nLine 2" }),
    );
    expect(state.done).toBeTruthy();
    expect(rpc).toHaveBeenCalledWith("approve_client_report", {
      p_report_id: ID,
      p_seen: SEEN,
      p_summary: "Line 1\nLine 2",
    });
  });

  it.each([
    ["refresh_client_report", refreshReport],
    ["send_client_report", sendReport],
    ["reopen_client_report", reopenReport],
  ] as const)("%s", async (name, action) => {
    expect((await action({}, form({ id: ID }))).done).toBeTruthy();
    expect(rpc).toHaveBeenCalledWith(name, { p_report_id: ID });
    expect(revalidatePath).toHaveBeenCalledWith("/reports", "layout");
    rpc.mockClear();
    expect((await action({}, form({ id: "x" }))).error).toBeTruthy();
    expect(rpc).not.toHaveBeenCalled();
  });

  it("says a refusal in plain words, never the database's own", async () => {
    for (const [code, message, said] of [
      [
        "42501",
        "You cannot change this report",
        "You cannot change this report.",
      ],
      [
        "22023",
        "The report was changed after this page was opened",
        "Nothing was approved.",
      ],
      [
        "22023",
        "A daily report is sent only on its own day",
        "only on its own day",
      ],
      ["XX000", "relation private.x", "could not be saved"],
    ]) {
      answer = { data: null, error: { code, message } };
      expect((await sendReport({}, form({ id: ID }))).error).toContain(said);
    }
  });
});

describe("loadReports", () => {
  it("reads one month to its last day, and one row more than it shows", async () => {
    answer = { data: [{ id: "1" }, { id: "2" }, { id: "3" }], error: null };
    expect(await loadReports({ month: "2028-02", limit: 2 })).toEqual({
      rows: [{ id: "1" }, { id: "2" }],
      cut: true,
    });
    expect(steps).toContainEqual([
      "client_reports",
      "gte",
      "period_start",
      "2028-02-01",
    ]);
    expect(steps).toContainEqual([
      "client_reports",
      "lte",
      "period_start",
      "2028-02-29",
    ]);
    answer = { data: null, error: { code: "x" } };
    expect(await loadReports({})).toBeNull();
  });
});

describe("the words", () => {
  const now = new Date("2026-12-05T13:00:01Z");
  const report = {
    status_note: null,
    due_at: "2026-12-05T13:00:00Z",
    sent_at: null,
  };
  it("late counts only while the client has nothing", () => {
    expect(statusWords({ ...report, status: "draft" }, now)).toMatchObject({
      label: "Draft",
      late: true,
      tone: "critical",
    });
    expect(
      statusWords(
        { ...report, status: "draft", sent_at: "2026-12-04T00:00:00Z" },
        now,
      ),
    ).toMatchObject({ label: "Being corrected", late: false });
    expect(
      statusWords(
        { ...report, status: "waiting", status_note: "google_late" },
        now,
      ).reason,
    ).toContain("Google Ads");
  });
  it("a stored report that is not one shows nothing", () => {
    expect(readData(null)).toBeNull();
    expect(readData({ brand: 1 })).toBeNull();
    expect(readData({ brand: "Demo", sections: [] })).toMatchObject({
      notes: [],
      manager: null,
    });
  });
});
