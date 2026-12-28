import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { cleanup, render, screen, within } from "@testing-library/react";
import { type ReactElement, Suspense } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { meFor } from "@/components/layout/testing";
import type { AppRole } from "@/lib/enums";
import { linkedRecord } from "./_lib/load";
import { dayEnd, dayStart, readSearch, searchHref } from "./_lib/search";
import {
  actionText,
  type Entry,
  entryFields,
  MONEY,
  ownWords,
  valueInWords,
} from "./_lib/words";
import { axeFindings, namesWithoutTheirText } from "../axe-testing";
import AuditPage from "./page";

const requireMe = vi.fn();
vi.mock("@/lib/auth/require-me", () => ({ requireMe: () => requireMe() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

type Answer = { data: unknown; error: { code: string } | null };
let answers: Record<string, Answer>;
/** Every read: the table and what was asked of it. */
let reads: { table: string; calls: unknown[][] }[];
const rpc = vi.fn((name: string, args?: unknown) => {
  // The images come from their own function, for the entries that were read.
  if (name === "audit_images") {
    const { p_ids } = args as { p_ids: number[] };
    return Promise.resolve(
      images ?? {
        data: ((answers.audit_log.data ?? []) as Entry[])
          .filter((row) => p_ids.includes(row.id))
          .map(({ id, before, after }) => ({ id, before, after })),
        error: null,
      },
    );
  }
  return Promise.resolve(answers[name]);
});
let images: Answer | null;
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    rpc,
    from: (table: string) => {
      const calls: unknown[][] = [];
      reads.push({ table, calls });
      const chain: Record<string, unknown> = {
        then: (done: (answer: Answer) => unknown) =>
          Promise.resolve(answers[table] ?? { data: [], error: null }).then(
            done,
          ),
      };
      for (const name of [
        "select",
        "eq",
        "is",
        "in",
        "or",
        "gte",
        "lt",
        "lte",
        "order",
        "limit",
      ])
        chain[name] = (...args: unknown[]) => (
          calls.push([name, ...args]),
          chain
        );
      return chain;
    },
  }),
}));

const ASHA = "a0000000-0000-4000-8000-000000000001";
const TASK = "d0000000-0000-4000-8000-000000000001";
const GONE = "d0000000-0000-4000-8000-000000000009";
const entry = (id: number, more: Partial<Entry> = {}): Entry => ({
  id,
  at: "2026-12-26T04:30:00.123456+00:00",
  actor_id: ASHA,
  actor_role: "founder",
  action: "update",
  table_name: "tasks",
  record_id: TASK,
  before: { id: TASK, title: "Statics", status: "in_progress", due_on: null },
  after: {
    id: TASK,
    title: "Statics",
    status: "blocked",
    due_on: "2026-12-28",
  },
  ip: null,
  ...more,
});

beforeEach(() => {
  rpc.mockClear();
  images = null;
  reads = [];
  answers = {
    audit_coverage: {
      data: [
        { kind: "table", table_name: "tasks", column_name: null },
        ...Array.from({ length: 30 }, (_, n) => ({
          kind: "table",
          table_name: `table_${n}`,
          column_name: null,
        })),
        { kind: "hidden", table_name: "brand_contacts", column_name: "phone" },
        { kind: "ignored", table_name: "alerts", column_name: "last_seen_at" },
        { kind: "not_logged", table_name: "sync_runs", column_name: null },
      ],
      error: null,
    },
    people: {
      data: [{ id: ASHA, display_name: "Asha T.", full_name: "Asha Test" }],
      error: null,
    },
    tasks: { data: [{ id: TASK, key: "KG-7", title: "Statics" }], error: null },
    audit_log: { data: [entry(5)], error: null },
    search_records: { data: [], error: null },
  };
});
afterEach(cleanup);

/** Server components below the page are async: they are resolved before the render. */
async function settle(node: unknown): Promise<unknown> {
  if (Array.isArray(node)) return Promise.all(node.map(settle));
  if (node === null || typeof node !== "object" || !("props" in node))
    return node;
  const element = node as ReactElement<{ children?: unknown }>;
  if (
    typeof element.type === "function" &&
    element.type.constructor.name === "AsyncFunction"
  )
    return settle(
      await (element.type as (props: unknown) => Promise<unknown>)(
        element.props,
      ),
    );
  if (element.props.children === undefined) return element;
  return {
    ...element,
    props: { ...element.props, children: await settle(element.props.children) },
  };
}

async function renderAs(role: AppRole, params: Record<string, string> = {}) {
  requireMe.mockResolvedValue(meFor(role));
  const page = await settle(
    await AuditPage({ searchParams: Promise.resolve(params) }),
  );
  return render(<Suspense>{page as ReactElement}</Suspense>);
}
const log = () => reads.find((read) => read.table === "audit_log")?.calls ?? [];
const item = (id: number) =>
  within(document.querySelector(`[data-entry="${id}"]`) as HTMLElement);

describe("/admin/audit", () => {
  it.each(["business_head", "portal_admin"] as const)(
    "%s: reads it (docs/04 note 15)",
    async (role) => {
      await renderAs(role);
      expect(
        screen.getByRole("heading", { level: 1, name: "Audit log" }),
      ).toBeInTheDocument();
      expect(
        screen.queryByText(/You see the changes of the platform/) !== null,
      ).toBe(role === "portal_admin");
    },
  );

  it.each(["team_lead", "digital_marketing_head", "hr"] as const)(
    "%s: no access, and nothing is read",
    async (role) => {
      await renderAs(role);
      expect(
        screen.getByText("You do not have access to this"),
      ).toBeInTheDocument();
      expect(reads).toEqual([]);
      expect(rpc).not.toHaveBeenCalled();
    },
  );

  it("says who changed what, from and to, and links the record", async () => {
    await renderAs("founder");
    const line = item(5);
    expect(line.getByText("Asha T.")).toBeInTheDocument();
    expect(line.getByText("Changed “Statics” in Tasks")).toBeInTheDocument();
    expect(line.getByText(/In progress/)).toHaveTextContent(
      "In progress → became Blocked",
    );
    expect(line.getByText(/Empty/)).toHaveTextContent("Mon 28 Dec");
    expect(
      line.getByRole("link", { name: "Open KG-7 · Statics" }),
    ).toHaveAttribute("href", "/tasks/KG-7");
  });

  it("no link to a record the person cannot open now", async () => {
    answers.audit_log.data = [entry(5, { record_id: GONE })];
    await renderAs("founder");
    expect(item(5).queryByRole("link")).toBeNull();
  });

  it("hidden values are named, never shown", async () => {
    answers.audit_log.data = [
      entry(6, {
        table_name: "brand_contacts",
        before: { name: "Ravi", email: "[masked]", phone: "[masked]" },
        after: { name: "Ravi", email: "[masked]", phone: "[masked, changed]" },
      }),
    ];
    await renderAs("founder");
    const line = item(6);
    expect(line.getByText(/value is hidden/)).toBeInTheDocument();
    expect(line.getByText("Hidden here: Email, Phone.")).toBeInTheDocument();
    expect(document.body.textContent).not.toContain("[masked");
    expect(screen.getByText("Brand contacts: Phone")).toBeInTheDocument();
    expect(screen.getByText("Alerts: Last seen at")).toBeInTheDocument();
    expect(screen.getByText(/can read again: Sync runs/)).toBeInTheDocument();
  });

  it("one page in the database, newest first; the next one starts after its last entry", async () => {
    answers.audit_log.data = Array.from({ length: 51 }, (_, n) =>
      entry(100 - n),
    );
    await renderAs("founder", { action: "update" });
    expect(document.querySelectorAll("[data-entry]")).toHaveLength(50);
    expect(log()).toEqual(
      expect.arrayContaining([
        ["order", "at", { ascending: false }],
        ["order", "id", { ascending: false }],
        ["limit", 51],
      ]),
    );
    const href = screen
      .getByRole("link", { name: "Older entries" })
      .getAttribute("href") as string;
    cleanup();
    reads = [];
    await renderAs(
      "founder",
      Object.fromEntries(new URL(href, "http://x").searchParams),
    );
    expect(log()).toEqual(
      expect.arrayContaining([
        ["eq", "action", "update"],
        ["lte", "at", "2026-12-26T04:30:00.123456+00:00"],
        ["or", 'at.lt."2026-12-26T04:30:00.123456+00:00",id.lt.51'],
      ]),
    );
  });

  it("the search goes to the database, days in India", async () => {
    await renderAs("founder", {
      table: "tasks",
      person: "none",
      record: TASK,
      from: "2026-12-24",
      to: "2026-12-25",
    });
    expect(log()).toEqual(
      expect.arrayContaining([
        ["eq", "table_name", "tasks"],
        ["is", "actor_id", null],
        ["eq", "record_id", TASK],
        ["gte", "at", "2026-12-24T00:00:00+05:30"],
        ["lt", "at", "2026-12-25T18:30:00.000Z"],
      ]),
    );
  });

  it("a setting is found by its key", async () => {
    answers.settings = { data: [{ key: "digest_time" }], error: null };
    answers.audit_config_entries = { data: [5, 9], error: null };
    await renderAs("founder", { record: "digest_time" });
    expect(rpc).toHaveBeenCalledWith("audit_config_entries", {
      p_table: "settings",
      p_key: "digest_time",
    });
    expect(log()).toEqual(
      expect.arrayContaining([
        ["eq", "table_name", "settings"],
        ["in", "id", [5, 9]],
      ]),
    );
    // What the entries held is not asked of the table, in a filter either.
    expect(JSON.stringify(log())).not.toMatch(/before->|after->/);
    cleanup();
    reads = [];
    answers.audit_config_entries = { data: null, error: { code: "57014" } };
    await renderAs("founder", { record: "digest_time" });
    expect(screen.getByRole("alert")).toHaveTextContent("could not be read");
  });

  it("a name with several records asks which one; one with none says so", async () => {
    const found = (id: string, ref: string) => ({
      kind: "brand",
      id,
      ref,
      label: `Brand ${ref}`,
      detail: null,
      status: null,
    });
    answers.search_records.data = [found(TASK, "one"), found(GONE, "two")];
    await renderAs("founder", { record: "Brand" });
    expect(screen.getByRole("link", { name: "Brand two" })).toHaveAttribute(
      "href",
      `/admin/audit?record=${GONE}`,
    );
    expect(screen.queryByText(/there may be more/)).toBeNull();
    expect(log()).toEqual([]);
    cleanup();
    answers.search_records.data = [];
    await renderAs("founder", { record: "Nothing" });
    expect(screen.getByText("No such record")).toBeInTheDocument();
    expect(
      screen.getByText(/knows brands, tasks, people and leads/),
    ).toBeInTheDocument();
    expect(log()).toEqual([]);
  });

  // Review H-1: the function takes p_query, and nothing but this test looks at the names.
  it("a number or a name goes to search_records with the arguments it takes", async () => {
    answers.search_records.data = [
      {
        kind: "task",
        id: TASK,
        ref: "KG-7",
        label: "Statics",
        detail: null,
        status: "blocked",
      },
    ];
    await renderAs("founder", { record: "KG-7" });
    expect(rpc).toHaveBeenCalledWith("search_records", {
      p_query: "KG-7",
      p_limit: 10,
    });
    expect(log()).toContainEqual(["eq", "record_id", TASK]);
    expect(item(5).getByText("Asha T.")).toBeInTheDocument();
    // The names the function has in the database.
    const dir = resolve(__dirname, "../../../../../../supabase/migrations");
    const [, args] = readdirSync(dir)
      .filter((file) => file.endsWith("_search_rpc.sql"))
      .map((file) => readFileSync(resolve(dir, file), "utf8"))
      .flatMap((text) => [
        ...text.matchAll(/function public\.search_records\(([^)]*)\)/g),
      ])
      .at(0)!;
    expect(args.match(/p_\w+/g)).toEqual(["p_query", "p_limit"]);
  });

  it("says that there may be more than the ten of a kind", async () => {
    answers.search_records.data = Array.from({ length: 10 }, (_, n) => ({
      kind: "person",
      id: `a0000000-0000-4000-8000-0000000000${10 + n}`,
      ref: `p${n}`,
      label: `Person ${n}`,
      detail: null,
      status: null,
    }));
    await renderAs("founder", { record: "Person" });
    expect(screen.getByText(/there may be more/)).toBeInTheDocument();
  });

  // Review L-2: the log is never rewritten, so only this function may bring what an entry held.
  it("what an entry held comes from audit_images, not from the log itself", async () => {
    await renderAs("founder");
    const columns = String(log().find(([name]) => name === "select")?.[1]);
    expect(columns).not.toMatch(/before|after/);
    expect(rpc).toHaveBeenCalledWith("audit_images", { p_ids: [5] });
    cleanup();
    images = { data: null, error: { code: "57014" } };
    await renderAs("founder");
    expect(screen.getByRole("alert")).toHaveTextContent("could not be read");
  });

  it("the check of names finds the label axe refused in the browser", () => {
    const { container } = render(
      <>
        <a href="#x" aria-label="All changes of Office hours in the audit log">
          All changes in the audit log
        </a>
        <button aria-label="Save Office hours">Save</button>
      </>,
    );
    expect(namesWithoutTheirText(container)).toHaveLength(1);
  });

  it("the search is a named landmark with one button, names hold what is shown, and axe agrees", async () => {
    const { container } = await renderAs("founder");
    const form = within(
      screen.getByRole("search", { name: "Search the audit log" }),
    );
    expect(form.getAllByRole("button", { name: "Search" })).toHaveLength(1);
    for (const name of [
      "Record",
      "Changed by",
      "Table",
      "What happened",
      "From day",
      "To day",
    ])
      expect(form.getAllByLabelText(name)).toHaveLength(1);
    container.querySelectorAll("details").forEach((part) => (part.open = true));
    expect(namesWithoutTheirText(container)).toEqual([]);
    expect(await axeFindings(container)).toEqual([]);
  });

  it("the Portal Admin's few tables are named, so their index serves the page", async () => {
    answers.audit_coverage.data = [
      { kind: "table", table_name: "imports", column_name: null },
      { kind: "table", table_name: "settings", column_name: null },
    ];
    await renderAs("portal_admin");
    expect(log()).toEqual(
      expect.arrayContaining([["in", "table_name", ["imports", "settings"]]]),
    );
    expect(screen.getByText(/platform's own tables/)).toBeInTheDocument();
  });

  it("says when the log cannot be read, or nothing matches", async () => {
    answers.audit_log = { data: null, error: { code: "57014" } };
    await renderAs("founder");
    expect(screen.getByRole("alert")).toHaveTextContent("could not be read");
    cleanup();
    answers.audit_log = { data: [], error: null };
    await renderAs("founder", { action: "delete" });
    expect(screen.getByText("No entries match")).toBeInTheDocument();
  });
});

describe("the address", () => {
  it("leaves out what it does not know", () => {
    expect(
      readSearch({
        table: "tasks; drop",
        action: "hack",
        person: "x",
        from: "2026-02-31",
        to: "soon",
        before: "2026-12-26T04:30:00Z,id.gt.0_5",
      }),
    ).toEqual({
      table: null,
      action: null,
      person: null,
      record: null,
      from: null,
      to: null,
      before: null,
    });
  });

  it("keeps the search on the next page", () => {
    const search = readSearch({ table: "tasks", from: "2026-12-24" });
    const href = searchHref(search, {
      before: { at: "2026-12-26T04:30:00+00:00", id: 5 },
    });
    expect(
      readSearch(Object.fromEntries(new URL(href, "http://x").searchParams)),
    ).toEqual({
      ...search,
      before: { at: "2026-12-26T04:30:00+00:00", id: 5 },
    });
  });

  it("a day is a day in India", () => {
    expect(new Date(dayStart("2026-12-24")).toISOString()).toBe(
      "2026-12-23T18:30:00.000Z",
    );
    expect(dayEnd("2026-12-24")).toBe("2026-12-24T18:30:00.000Z");
  });
});

describe("the words", () => {
  const now = new Date("2026-12-26T06:00:00Z");
  const say = (table: string, column: string, value: unknown) =>
    valueInWords(table, column, value, new Map([[ASHA, "Asha T."]]), now);

  it("values: money in rupees, times in IST, people by name, empty as empty", () => {
    expect(say("contracts", "monthly_fee", 3_500_000)).toBe("₹35,000");
    expect(say("tasks", "estimate", 0)).toBe("0");
    expect(say("tasks", "due_at", "2026-12-24T12:30:00+00:00")).toBe(
      "Thu 24 Dec, 6:00 pm",
    );
    expect(say("tasks", "owner_id", ASHA)).toBe("Asha T.");
    expect(say("tasks", "owner_id", GONE)).toBe("A record (d0000000)");
    expect(say("tasks", "note", null)).toBe("Empty");
    expect(say("tasks", "note", "")).toBe("Empty");
    expect(say("settings", "key", "digest_time")).toBe("digest_time");
    expect(say("tasks", "extra", { a: "x".repeat(900) })).toHaveLength(601);
  });

  // A new money column must be added to MONEY, or its paise would be shown as a plain number.
  it("the money columns are those of the spec", () => {
    const spec = JSON.parse(
      readFileSync(
        resolve(__dirname, "../../../../../../spec/schema.json"),
        "utf8",
      ),
    ) as unknown;
    const tables = (
      Array.isArray(spec)
        ? spec
        : Object.values((spec as { tables: object }).tables)
    ) as { name: string; columns: { name: string; type: string }[] }[];
    // Written by jobs only and not in the log (audit.excluded_tables).
    const notLogged = ["ad_metrics_daily", "ad_spend_intraday"];
    const missing = tables.flatMap((table) =>
      table.columns
        .filter(
          (column) =>
            column.type === "money" &&
            !notLogged.includes(table.name) &&
            !MONEY[table.name]?.includes(column.name),
        )
        .map((column) => `${table.name}.${column.name}`),
    );
    expect(missing).toEqual([]);
  });

  it("events, additions and deletions", () => {
    expect(actionText(entry(1, { action: "sign_in" }))).toBe("signed in");
    const added = entry(1, { action: "insert", before: null });
    expect(actionText(added)).toBe("added “Statics” in Tasks");
    expect(
      entryFields(added, new Map(), now).changes.map((change) => change.column),
    ).toEqual(["title", "status", "due_on"]);
    const deleted = entry(1, { action: "delete", after: null });
    expect(actionText(deleted)).toBe("deleted “Statics” in Tasks");
    expect(entryFields(deleted, new Map(), now).changes[0]).toMatchObject({
      from: "Statics",
    });
  });

  it("a column whose own change is not recorded is named as such", () => {
    const both = entry(1, {
      table_name: "alerts",
      before: { state: "open", last_seen_at: "2026-12-26T04:00:00Z" },
      after: { state: "snoozed", last_seen_at: "2026-12-26T05:00:00Z" },
    });
    const fields = entryFields(both, new Map(), now, ["last_seen_at"]);
    expect(fields.changes).toHaveLength(1);
    expect(fields.ignored).toEqual(["Last seen at"]);
  });

  it("settings and alert rules in the words of their own pages", () => {
    const setting = (before: unknown, after: unknown) =>
      ownWords(
        entry(1, {
          table_name: "settings",
          before: { key: "k", value: before },
          after: { key: "k", value: after },
        }),
      );
    expect(setting("07:30", "08:00")).toEqual(["7:30 am → 8:00 am"]);
    expect(
      setting({ min_per_deed_paise: 100 }, { min_per_deed_paise: 200 }),
    ).toEqual([
      "For a single piece of work (₹): ₹1 → For a single piece of work (₹): ₹2",
    ]);
  });

  it("the closest record with a page", () => {
    const child = (after: Record<string, unknown>) =>
      linkedRecord(entry(1, { table_name: "task_events", after }));
    expect(child({ task_id: TASK, brand_id: GONE })).toEqual({
      table: "tasks",
      id: TASK,
    });
    expect(child({ brand_id: GONE })).toEqual({ table: "brands", id: GONE });
    expect(child({})).toBeNull();
  });
});
