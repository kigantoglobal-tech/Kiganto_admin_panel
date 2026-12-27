import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { meFor } from "@/components/layout/testing";
import type { AppRole } from "@/lib/enums";
import { loadRunsSummary } from "./_lib/load";
import {
  durationText,
  pick,
  rowsText,
  type Run,
  targetsText,
} from "./_lib/runs";
import SyncRunsPage from "./page";

const requireMe = vi.fn();
vi.mock("@/lib/auth/require-me", () => ({ requireMe: () => requireMe() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
let result: { data: unknown; error: unknown; count?: number | null };
const calls: unknown[][] = [];
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    from: (table: string) => {
      calls.push(["from", table]);
      const chain = Object.assign(Promise.resolve(result), {
        select: (columns: string) => (calls.push(["select", columns]), chain),
        order: () => chain,
        limit: () => chain,
        gte: (column: string) => (calls.push(["gte", column]), chain),
        eq: (column: string, value: string) => (
          calls.push(["eq", column, value]),
          chain
        ),
      });
      return chain;
    },
  }),
}));

const RUN: Run = {
  id: "r1",
  provider: "meta",
  job: "meta.insights.hourly",
  status: "partial",
  started_at: "2026-12-24T09:00:00Z",
  finished_at: "2026-12-24T09:01:05Z",
  rows_in: 1200,
  rows_upserted: 1199,
  rows_failed: 1,
  targets_total: 4,
  targets_failed: 1,
  operations: null,
  error: "http_403",
  has_more: false,
};

beforeEach(() => {
  calls.length = 0;
  result = { data: [], error: null };
});
afterEach(cleanup);

async function renderAs(role: AppRole, query: Record<string, string> = {}) {
  requireMe.mockResolvedValue(meFor(role));
  render(await SyncRunsPage({ searchParams: Promise.resolve(query) }));
}

describe("/admin/sync-runs", () => {
  it("nothing has run: Not connected, not a zero", async () => {
    await renderAs("portal_admin");
    expect(screen.getByText("No sync has run yet")).toBeInTheDocument();
    expect(screen.getByText(/Not connected/)).toBeInTheDocument();
  });

  it("shows a run's counts, its problem in words and its code", async () => {
    result.data = [
      RUN,
      { ...RUN, id: "r2", error: "time_limit", has_more: true },
    ];
    await renderAs("business_head");
    expect(
      screen.getAllByText("1,200 read · 1,199 written · 1 unusable")[0],
    ).toBeInTheDocument();
    expect(screen.getAllByText("1 of 4 failed")[0]).toBeInTheDocument();
    expect(screen.getAllByText("1 min 5 s")[0]).toBeInTheDocument();
    expect(screen.getAllByText("http_403")[0]).toBeInTheDocument();
    expect(
      screen.getAllByText(/Not everything was read: the next run goes on/),
    ).toHaveLength(2);
    // The Business Head reads connections too (user decision 2026-12-25).
    expect(
      screen.getByRole("link", { name: "Open integrations" }),
    ).toHaveAttribute("href", "/admin/integrations");
    // The saved place itself is never asked for.
    expect(calls.find(([name]) => name === "select")?.[1]).not.toMatch(
      /resume|secret_ref/,
    );
  });

  it.each(["employee", "digital_marketing_head", "hr"] as const)(
    "%s: no access, and nothing is read",
    async (role) => {
      await renderAs(role);
      expect(
        screen.getByText("You do not have access to this"),
      ).toBeInTheDocument();
      expect(calls).toEqual([]);
    },
  );

  it("filters by known values only", async () => {
    await renderAs("founder", { provider: "meta", status: "made up" });
    expect(calls.filter(([name]) => name === "eq")).toEqual([
      ["eq", "provider", "meta"],
    ]);
    expect(screen.getByText("No runs match")).toBeInTheDocument();
    expect(pick(["failed", "ok"], ["ok", "failed"])).toBe("failed");
  });

  it("the home's summary: read as the person; a database that does not answer is not a zero", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    requireMe.mockResolvedValue(meFor("portal_admin"));
    const now = new Date("2026-12-24T09:00:00Z");
    result = { data: [{ id: "r1" }], error: null, count: 2 };
    expect(await loadRunsSummary(now)).toEqual({ any: true, failed: 2 });
    expect(calls).toContainEqual(["eq", "status", "failed"]);
    expect(calls).toContainEqual(["gte", "started_at"]);
    result = { data: null, error: { code: "57014" }, count: null };
    expect(await loadRunsSummary(now)).toBeNull();
    warn.mockRestore();
  });

  it("shows the requests that count against Google's daily limit", async () => {
    result.data = [
      { ...RUN, provider: "google_ads", operations: 1234 },
      { ...RUN, id: "r2", provider: "google_ads" },
      { ...RUN, id: "r3" },
    ];
    await renderAs("portal_admin");
    expect(
      screen.getByRole("columnheader", { name: "Requests" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "1,234" })).toBeInTheDocument();
    // Not counted is not the same as a source without a limit, nor as 0 (G-10).
    expect(
      screen.getByRole("cell", { name: "Not counted" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("cell", { name: "No daily limit" }),
    ).toBeInTheDocument();
    expect(calls.find(([name]) => name === "select")?.[1]).toContain(
      "operations",
    );
  });

  it("missing counts are said to be missing", () => {
    const run = {
      ...RUN,
      rows_in: null,
      rows_upserted: null,
      targets_total: null,
      finished_at: null,
    };
    expect([rowsText(run), targetsText(run), durationText(run)]).toEqual([
      "Not counted",
      "Not counted",
      "Still running",
    ]);
  });
});
