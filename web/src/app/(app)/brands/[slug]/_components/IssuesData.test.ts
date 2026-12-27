import { beforeEach, describe, expect, it, vi } from "vitest";

// The reads of the client issues section, over a small stand-in that applies
// the filters it is given to its rows. Fictional ids (G-13).

type Row = Record<string, unknown>;
const requireMe = vi.fn();
vi.mock("@/lib/auth/require-me", () => ({ requireMe: () => requireMe() }));

let tables: Record<string, Row[]>;
let failing: string | null;
const rpc = vi.fn();
function from(table: string) {
  let rows = [...(tables[table] ?? [])];
  const answer = () =>
    failing === table
      ? { data: null, error: { code: "XX000" } }
      : { data: rows, error: null };
  const query = {
    select: () => query,
    order: () => query,
    eq: (column: string, value: unknown) => {
      rows = rows.filter((row) => row[column] === value);
      return query;
    },
    in: (column: string, values: unknown[]) => {
      rows = rows.filter((row) => values.includes(row[column]));
      return query;
    },
    limit: (count: number) => {
      rows = rows.slice(0, count);
      return query;
    },
    maybeSingle: async () => ({
      ...answer(),
      data: answer().data?.[0] ?? null,
    }),
    then: (resolve: (value: unknown) => unknown) =>
      Promise.resolve(answer()).then(resolve),
  };
  return query;
}
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    from,
    rpc: (...args: unknown[]) => rpc(...args),
  }),
}));

import {
  ACTIVE_LIMIT,
  CLOSED_LIMIT,
  type IssuesLoad,
  loadIssues,
} from "./IssuesData";

const BRAND = "b0000000-0000-4000-8000-000000000001";
const OTHER = "b0000000-0000-4000-8000-000000000002";
const id = (n: number) =>
  `77000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const issue = (n: number, over: Row = {}): Row => ({
  id: id(n),
  brand_id: BRAND,
  summary: `Issue ${n}`,
  status: "open",
  severity: "high",
  earlier_rounds: null,
  owner: null,
  department: null,
  ...over,
});
const many = (count: number, start: number, over: Row = {}) =>
  Array.from({ length: count }, (_, i) => issue(start + i, over));
function ok(load: IssuesLoad) {
  if (load.state !== "ok") throw new Error(`state ${load.state}`);
  return load;
}
const ids = (rows: { id: string }[]) => rows.map((row) => row.id);

beforeEach(() => {
  requireMe.mockReset().mockResolvedValue({ person: { id: "p8" } });
  failing = null;
  tables = {
    brands: [
      {
        id: BRAND,
        manager: { id: "p8", full_name: "Harish Test", display_name: null },
      },
      { id: OTHER, manager: null },
    ],
    client_issues: [],
    departments: [{ id: "d1", name: "SEO" }],
  };
  rpc.mockReset().mockImplementation(async (name: string) => ({
    data:
      name === "client_issue_owners"
        ? [
            { person_id: "p8", person_name: "Harish T.", has_login: true },
            { person_id: "p9", person_name: "Jai T.", has_login: false },
          ]
        : [{ record_id: id(1), open_count: 2, top_severity: "high" }],
    error: null,
  }));
});

describe("loadIssues", () => {
  it("lists this brand's issues only, open apart from closed", async () => {
    tables.client_issues = [
      issue(1),
      issue(2, { status: "responded" }),
      issue(3, { status: "resolved" }),
      issue(4, { status: "cancelled" }),
      issue(5, { brand_id: OTHER }),
      issue(6, { brand_id: OTHER, status: "resolved" }),
    ];
    const load = ok(await loadIssues(BRAND, true));
    expect(ids(load.active)).toEqual([id(1), id(2)]);
    expect(ids(load.closed)).toEqual([id(3), id(4)]);
    expect(load.active[0].earlier_rounds).toEqual([]);
    expect(load.alerts.get(id(1))).toEqual({
      recordId: id(1),
      open: 2,
      severity: "high",
    });
    expect(load.accountManager).toEqual({ id: "p8", name: "Harish Test" });
    expect(load.meId).toBe("p8");
  });

  it("adds a linked issue past the limits, and says that more exist", async () => {
    tables.client_issues = [
      ...many(ACTIVE_LIMIT + 2, 1),
      ...many(CLOSED_LIMIT + 2, 201, { status: "resolved" }),
    ];
    const last = id(ACTIVE_LIMIT + 2);
    const open = ok(await loadIssues(BRAND, false, last));
    expect(open.active).toHaveLength(ACTIVE_LIMIT + 1);
    expect(open.active[0].id).toBe(last);
    expect(open.closed).toHaveLength(CLOSED_LIMIT);
    expect([open.activeCut, open.closedCut]).toEqual([true, true]);
    const closed = ok(await loadIssues(BRAND, false, id(201 + CLOSED_LIMIT)));
    expect(closed.closed[0].id).toBe(id(201 + CLOSED_LIMIT));
  });

  it("never shows an issue of another brand through a link", async () => {
    tables.client_issues = [issue(1), issue(5, { brand_id: OTHER })];
    const load = ok(await loadIssues(BRAND, true, id(5)));
    expect(ids([...load.active, ...load.closed])).toEqual([id(1)]);
  });

  it("gives the brand's writers the people, with who has signed in, and readers none", async () => {
    const writer = ok(await loadIssues(BRAND, true));
    expect(rpc).toHaveBeenCalledWith("client_issue_owners", {
      p_brand_id: BRAND,
    });
    expect(writer.owners).toEqual([
      { id: "p8", label: "Harish T.", hasLogin: true },
      { id: "p9", label: "Jai T.", hasLogin: false },
    ]);
    expect(writer.departments).toEqual([{ id: "d1", label: "SEO" }]);
    rpc.mockClear();
    const reader = ok(await loadIssues(BRAND, false));
    expect(rpc).not.toHaveBeenCalled();
    expect([reader.owners, reader.departments]).toEqual([[], []]);
  });

  it("tells no access from an error, and shows issues without their alerts", async () => {
    tables.client_issues = [issue(1)];
    expect(await loadIssues("b-hidden", true)).toEqual({ state: "no_access" });
    for (const table of ["brands", "client_issues", "departments"]) {
      failing = table;
      expect(await loadIssues(BRAND, true)).toEqual({ state: "error" });
    }
    failing = null;
    rpc.mockResolvedValue({ data: null, error: { code: "XX000" } });
    const load = ok(await loadIssues(BRAND, false));
    expect(load.active).toHaveLength(1);
    expect(load.alerts.size).toBe(0);
  });

  it("checks the session first", async () => {
    requireMe.mockRejectedValue(new Error("NEXT_REDIRECT /login"));
    await expect(loadIssues(BRAND, true)).rejects.toThrow("NEXT_REDIRECT");
    expect(rpc).not.toHaveBeenCalled();
  });
});
