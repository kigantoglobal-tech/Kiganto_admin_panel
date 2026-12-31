import { prerender } from "react-dom/static";
import { cleanup } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { meFor } from "@/components/layout/testing";
import { APP_ROLES, type AppRole } from "@/lib/enums";
import { kpiRow } from "@/app/(app)/kpis/_lib/testing";
import { answers, clientOf, DECISIONS, num, WORK } from "./testing";

/**
 * The whole home of each role over a made-up company (testing.ts): which
 * blocks stand on it and in which order (the prototype's, P:1262-1292), and
 * what it says when something is missing. What a role may read is the
 * database's (supabase/tests/kpis/06_home*.test.sql).
 */

const requireMe = vi.fn();
const client = vi.fn();
vi.mock("@/lib/auth/require-me", () => ({ requireMe: () => requireMe() }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => client(),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: () => undefined }),
}));
vi.mock("@/components/threads/ThreadBadge", () => ({
  ThreadBadge: (p: { recordType: string; recordId: string | null }) => (
    <button type="button" data-badge={`${p.recordType}:${p.recordId}`} />
  ),
}));
vi.mock("./RemarkButton", () => ({
  RemarkButton: (p: { conversation: { anchor: string } }) => (
    <button type="button" data-remark={p.conversation.anchor}>
      Remark
    </button>
  ),
}));
vi.mock("@/components/layout/PageBar", () => ({
  PageBar: (p: { pageKey: string }) => <div data-page-bar={p.pageKey} />,
}));
vi.mock("@/components/data/KpiTile", () => ({
  KpiTile: (p: { row: { code: string } }) => <li data-kpi={p.row.code} />,
}));
vi.mock("@/app/(app)/tasks/_shared/alert-badges", () => ({
  loadAlertBadges: async () => new Map(),
}));
vi.mock("@/app/(app)/admin/integrations/_lib/load", () => ({
  loadIntegrations: async () => ({ connections: [], health: [] }),
}));
vi.mock("@/app/(app)/admin/sync-runs/_lib/load", () => ({
  loadRunsSummary: async () => ({ any: true, failed: 2 }),
}));

const { default: HomePage } = await import("@/app/(app)/page");

async function show(
  role: AppRole,
  more: Record<string, unknown> = {},
  tables: Record<string, unknown> = {},
) {
  requireMe.mockResolvedValue(meFor(role, "SEO"));
  const db = clientOf(role, answers(role, more), {
    people: [{ daily_update_required: true, full_name: "Asha Test" }],
    ...tables,
  });
  const rpc = vi.spyOn(db, "rpc");
  client.mockReturnValue(db);
  const { prelude } = await prerender(await HomePage());
  document.body.innerHTML = await new Response(prelude).text();
  // What came later stands in hidden boxes until the browser puts it in the place of its fallback.
  for (const box of document.querySelectorAll('div[hidden][id^="S:"]')) {
    const place = document.getElementById(`B:${box.id.slice(2)}`)!;
    while (place.nextSibling && place.nextSibling.nodeValue !== "/$")
      place.nextSibling.remove();
    place.replaceWith(...box.childNodes);
    box.remove();
  }
  return rpc;
}
const sections = () =>
  [...document.querySelectorAll("[data-home-section]")]
    .filter((el) => !el.closest('[data-home-section="more"] *'))
    .map((el) => el.getAttribute("data-home-section"));
const section = (id: string) =>
  document.querySelector<HTMLElement>(`[data-home-section="${id}"]`)!;
const text = (el: Element | null) =>
  (el?.textContent ?? "").replace(/\s+/g, " ").trim();

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-28T06:00:00Z") });
});
afterEach(() => {
  vi.useRealTimers();
  document.body.innerHTML = "";
  cleanup();
});

const COMPANY = [
  "units",
  "fees",
  "alerts",
  "pitch",
  "calls",
  "work",
  "meetings",
];
const HEAD = ["brands", "alerts", "work", "meetings", "decisions", "approvals"];
const OWN = ["brands", "alerts", "work", "meetings"];
const KPI = { kpi_scorecard: [kpiRow()] };

describe("the blocks of each home, in the order of the prototype", () => {
  const ORDER: Record<AppRole, readonly string[]> = {
    founder: [
      ...COMPANY,
      "decisions",
      "approvals",
      "departments",
      "kpis",
      "latest-changes",
    ],
    business_head: [
      ...COMPANY,
      "decisions",
      "approvals",
      "departments",
      "kpis",
      "latest-changes",
    ],
    digital_marketing_head: [...HEAD, "departments", "kpis"],
    operations_head: [...HEAD, "departments", "kpis"],
    team_lead: [...HEAD, "kpis"],
    sales_head: [
      "brands",
      "alerts",
      "calls",
      "work",
      "meetings",
      "decisions",
      "approvals",
      "kpis",
    ],
    account_manager: [
      "brands",
      "alerts",
      "calls",
      "work",
      "meetings",
      "decisions",
      "approvals",
      "kpis",
    ],
    sales_ops: [
      "brands",
      "alerts",
      "calls",
      "work",
      "meetings",
      "approvals-some",
      "kpis",
    ],
    // No brands of their own (docs/04 §1).
    sales_exec: [
      "alerts",
      "calls",
      "work",
      "meetings",
      "approvals-some",
      "kpis",
    ],
    employee: [...OWN, "approvals-some", "kpis"],
    hr: ["alerts", "work", "meetings", "approvals-some", "kpis"],
    talent: ["alerts", "work", "meetings", "approvals-some", "kpis"],
    finance: ["alerts", "work", "meetings", "approvals-some", "kpis"],
    portal_admin: ["never-signed-in", "recent-changes", "alerts", "kpis"],
  };

  it.each(APP_ROLES)("%s", async (role) => {
    await show(role, KPI);
    expect(document.querySelector("[data-home-loading]")).toBeNull();
    expect(document.querySelector("[data-not-loaded]")).toBeNull();
    expect(sections()).toEqual([...ORDER[role], "more"]);
  });
});

describe("the top of the page", () => {
  it("is the company for the two at the top, with the remarks of their page", async () => {
    await show("founder");
    expect(text(document.querySelector("h1"))).toBe("Company today");
    expect(document.querySelector("[data-page-bar=reviews]")).not.toBeNull();
    const strip = [
      ...document.querySelectorAll('[aria-label="In numbers"] > *'),
    ].map(text);
    expect(strip).toEqual([
      "3 Active brands",
      "₹17.65L Monthly billing",
      // What is not in a sum is said, never left out without a word (G-10).
      "₹4.04L Ad spend today 2 accounts not counted",
      "11 Overdue",
      "3 Blocked",
      "6 Alerts",
      "1 Decisions open",
    ]);
  });

  it("is the role, its department and how many brands for a Team Lead", async () => {
    await show("team_lead");
    expect(text(document.querySelector("h1"))).toBe("Team Lead · SEO");
    expect(document.body).toHaveTextContent(
      "Every record in SEO and the 3 brands it serves.",
    );
    expect(document.querySelector("[data-page-bar]")).toBeNull();
  });

  it("asks for the daily update while it is due, and then says quietly since when it is in", async () => {
    await show("employee");
    expect(document.querySelector("[data-my-update=due]")).toHaveTextContent(
      "Your daily update is not submitted today.",
    );
    await show("employee", { daily_update_board: [] });
    expect(document.querySelector("[data-my-update]")).toBeNull();
    await show(
      "employee",
      {},
      {
        daily_updates_public: [
          { id: "u", submitted_at: "2026-12-28T05:00:00Z", is_late: false },
        ],
      },
    );
    const quiet = document.querySelector("[data-my-update=submitted]")!;
    expect(text(quiet)).toBe(
      "Your daily update is in since 10:30 am. Open today's update",
    );
    expect(quiet.querySelector("a")).toHaveAttribute(
      "href",
      "/updates?view=mine",
    );
    // Whoever writes none is not asked (Q-12).
    await show("founder", {}, { people: [{ daily_update_required: false }] });
    expect(document.querySelector("[data-my-update]")).toBeNull();
  });
});

describe("the blocks", () => {
  it("the branches: the fee, people, brands and overdue tasks, each with its list, and the way to the branch", async () => {
    await show("founder");
    const card = document.querySelector('[data-unit="agency"]')!;
    expect(text(card)).toBe(
      "Kiganto Agency25 people₹9.6L / month12 brands·4 overdue tasks",
    );
    expect(
      [...card.querySelectorAll("a")].map((a) => a.getAttribute("href")),
    ).toEqual([
      "/departments",
      "/home/unit-people?key=agency",
      "/home/unit-revenue?key=agency",
      "/home/unit-brands?key=agency",
      "/home/unit-overdue?key=agency",
    ]);
    expect(card.querySelector('[data-badge="page:null"]')).not.toBeNull();
  });

  it("the alerts: five or eight, the severity in words, and how many more there are", async () => {
    await show("founder");
    expect(section("alerts").querySelectorAll("[data-alert]")).toHaveLength(5);
    expect(text(section("alerts").querySelector("[data-alert]"))).toBe(
      "Oakline Furniture Meta Ads account: payment issue. Critical Open",
    );
    expect(section("alerts")).toHaveTextContent("36 more in the list of");
    const none = { home_alerts: { total: 0, keys: {}, rows: [] } };
    await show("founder", none);
    expect(section("alerts")).toHaveTextContent("No alerts right now.");
    // Everybody else: the strip says 0 already.
    await show("employee", none);
    expect(section("alerts")).toBeNull();
  });

  it("the work: what needs attention in a scope, or one's own, with late days in red", async () => {
    await show("team_lead");
    expect(section("work")).toHaveTextContent("Needs attention first");
    const [first, , third, fourth] =
      section("work").querySelectorAll("tbody tr");
    expect(text(first)).toBe(
      "KG-1071Collect usage-rights forms from 6 creators Influencers · Aurum Jewels · High priorityOmar H.3 days ago, overdueBlocked",
    );
    expect(text(third)).toContain("Influencers · High priority");
    expect(text(third)).toContain("Yesterday");
    expect(text(fourth)).toContain("Today");
    expect(fourth.querySelector(".text-status-critical")).toBeNull();
    await show("employee");
    expect(section("work")).toHaveTextContent("My work, soonest first");
    await show("employee", {
      home_work: { ...WORK("mine"), total: 0, rows: [] },
    });
    expect(section("work")).toHaveTextContent("No open tasks for you.");
  });

  it("the decisions: who asks, who decides, and the button only for whom it waits for", async () => {
    await show("founder");
    const [mine, other] =
      section("decisions").querySelectorAll("[data-decision]");
    expect(text(mine)).toContain("Due tomorrow");
    expect(text(mine)).toContain("If delayed: Proposal slips a week");
    expect(text(mine)).toContain("Raised by Aditi C. · owner Asha Test");
    expect(
      mine.querySelector('a[href="/decisions/d0"] .sr-only'),
    ).not.toBeNull();
    expect(text(other)).toContain("Due today");
    expect(text(other)).not.toContain("Mark decided");
    expect(mine.querySelector("[data-remark]")).toHaveAttribute(
      "data-remark",
      "decision:d0",
    );
    await show("team_lead");
    expect(section("decisions")).toHaveTextContent("Decisions you raised");
    await show("team_lead", {
      home_decisions: { ...DECISIONS, total: 0, rows: [] },
    });
    expect(section("decisions")).toBeNull();
  });

  it("the department table: no lead, a missing update and the rule of the health are said", async () => {
    await show("operations_head");
    const rows = section("departments").querySelectorAll("[data-department]");
    expect([...rows].map(text)).toEqual([
      "Social mediaKiganto AgencyTara M.311TodayAmber",
      "SEOKiganto AgencyNeel A.330Update not submittedLast Sun 27 DecRed",
      "AIKiganto AgencyTo confirm200No lead yetGreen",
    ]);
    expect(section("departments")).toHaveTextContent(
      "3 or more is red, 1 or 2 amber",
    );
  });

  it("the scorecard: the role's KPIs, then the department's under their own heading; none without KPIs", async () => {
    await show("team_lead", {
      kpi_scorecard: [
        kpiRow({ code: "TL-01" }),
        kpiRow({
          code: "SEO-01",
          source: "department",
          department_code: "seo",
        }),
      ],
    });
    expect(
      [...section("kpis").querySelectorAll("h2, h3, [data-kpi]")].map(
        (el) => el.getAttribute("data-kpi") ?? text(el),
      ),
    ).toEqual([
      "Team Lead scorecard",
      "TL-01",
      "SEO department KPIs",
      "SEO-01",
    ]);
    await show("finance");
    expect(section("kpis")).toBeNull();
  });

  it("more for you: lines with only what is not 0, and the branches side by side", async () => {
    await show("founder");
    const more = section("more");
    expect(
      more.querySelector('[data-count="unit-alerts:agency"]'),
    ).toHaveAttribute("data-value", "2");
    expect(more).toHaveTextContent("Outside the branches");
    const row = more.querySelector('[data-home-section="weekly"]')!;
    expect(row).toHaveAttribute("aria-label", "Weekly summaries");
    expect(
      row.querySelector('[data-count="weekly-summaries:missing"]'),
    ).toBeNull();
    expect(
      row.querySelector('[data-count="weekly-summaries:late"]'),
    ).toHaveAttribute("href", "/home/weekly-summaries?key=late");
  });
});

describe("what could not be read says so, and the rest stands (G-10)", () => {
  it.each([
    ["home_alerts", "The alerts"],
    ["home_work", "The tasks"],
    ["home_meetings", "Your meetings"],
    ["home_decisions", "The decisions"],
    ["home_fee_months", "The monthly fees"],
    ["home_cross_sell", "The brands to pitch"],
    ["departments_overview", "The departments"],
    ["kpi_scorecard", "Your KPIs"],
  ])("%s", async (name, what) => {
    await show("founder", { ...KPI, [name]: null });
    const said = [...document.querySelectorAll("[data-not-loaded]")].map(text);
    expect(said).toEqual([
      `${what} could not be loaded. Try again in a moment.`,
    ]);
    expect(section("units")).not.toBeNull();
  });

  it("the numbers", async () => {
    await show("founder", { home_section: null });
    expect(document.body).toHaveTextContent(
      "Your numbers could not be loaded.",
    );
    expect(document.querySelector("[data-count]")).toBeNull();
    expect(section("work")).not.toBeNull();
  });

  it("a sum with nothing read is not known, never ₹0", async () => {
    await show("founder", {
      home_section: {
        tiles: { "spend-today": { ...num(46, { missing: 46 }), keys: {} } },
        rows: [],
        units: null,
        departments: null,
      },
    });
    const cell = document.querySelector("[data-figure=spend-today]");
    expect(text(cell)).toBe("Not known Ad spend today 46 accounts not counted");
  });
});

it("the Portal Admin keeps the figures of the other reads when their own numbers fail", async () => {
  await show("portal_admin", { home_section: null });
  expect(document.body).toHaveTextContent("Your numbers could not be loaded.");
  expect(
    [...document.querySelectorAll('[aria-label="In numbers"] > *')].map(text),
  ).toEqual(["Not connected Connections", "14 Roles defined"]);
});

it("asks for all the lines of More for you together, 20 numbers a call", async () => {
  const rpc = await show("digital_marketing_head");
  const calls = rpc.mock.calls.flatMap(([name, args]) =>
    name === "home_section" ? [(args as { p_tiles: string[] }).p_tiles] : [],
  );
  // One for what waits for a decision; it brings its records along.
  expect(calls).toContainEqual(["approvals"]);
  const lines = calls.filter(
    ([first]) => first !== "approvals" && !first.startsWith("scope-"),
  );
  expect(lines).toHaveLength(2);
  expect(lines[0]).toHaveLength(20);
});

it("the Portal Admin's home: who never signed in, the connections, sync runs and imports", async () => {
  await show("portal_admin");
  expect(text(document.querySelector("h1"))).toBe("Access administration");
  expect(
    [...document.querySelectorAll('[aria-label="In numbers"] > *')].map(text),
  ).toEqual([
    "0 Mapped employees",
    "0 Never signed in",
    "Not connected Connections",
    "14 Roles defined",
  ]);
  expect(section("never-signed-in")).toHaveTextContent(
    "Ravi K.Joined Wed 2 Dec",
  );
  expect(section("never-signed-in")).toHaveTextContent("2 more");
  expect(section("sync-runs")).toHaveTextContent(
    "2 failed in the last 24 hours",
  );
  expect(section("imports")).toHaveTextContent("Open imports");
});
