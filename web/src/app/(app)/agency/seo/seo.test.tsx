import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { meFor } from "@/components/layout/testing";
import type { Issue, Keyword, SiteRow } from "./_lib/data";
import type { Numbers } from "./_lib/model";
import { keywordStart } from "./_lib/start";
import { BrandSeo } from "./_components/BrandSeo";
import { KeywordForm } from "./_components/forms";
import IssuePage from "./issues/[id]/page";
import KeywordPage from "./keywords/[id]/page";
import SeoPage from "./page";
import SitePage from "./sites/[id]/page";
import NewSitePage from "./sites/new/page";

const requireMe = vi.fn();
vi.mock("@/lib/auth/require-me", () => ({ requireMe: () => requireMe() }));
const data = vi.hoisted(() => ({
  loadSites: vi.fn(),
  loadSiteRights: vi.fn(),
  canAddSites: vi.fn(),
  loadKeywords: vi.fn(),
  loadKeyword: vi.fn(),
  loadIssues: vi.fn(),
  loadIssue: vi.fn(),
  loadClicks: vi.fn(),
}));
vi.mock("./_lib/data", () => ({
  ...data,
  LIST_LIMIT: 300,
  KEYWORD_LIMIT: 1000,
}));
const choices = vi.hoisted(() => ({ loadCampaignOptions: vi.fn() }));
vi.mock("../influencers/_lib/data", () => choices);
const server = vi.hoisted(() => ({
  sent: [] as Record<string, string>[],
  ask: undefined as undefined | { question: string; value: string },
}));
vi.mock("./actions", () => {
  const refuse = async (_previous: object, form: FormData) => {
    const values = Object.fromEntries(form) as Record<string, string>;
    server.sent.push(values);
    if (server.ask && !values.confirm) return { ask: server.ask, values };
    return { error: "Refused", values };
  };
  return Object.fromEntries(
    "createSite addKeyword addIssue saveSite saveKeyword saveIssue"
      .split(" ")
      .map((name) => [name, refuse]),
  );
});
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
}));
vi.mock("@/components/threads/ThreadBadge", () => ({
  ThreadBadge: (props: {
    label: string;
    recordType: string;
    recordId: string | null;
    anchor: string;
    goTo: string;
  }) => (
    <button
      type="button"
      aria-label={`Remarks on ${props.label}`}
      data-key={`${props.recordType}|${props.recordId}|${props.anchor}|${props.goTo}`}
    />
  ),
}));
vi.mock("@/components/layout/PageBar", () => ({
  PageBar: ({ pageKey }: { pageKey: string }) => (
    <button type="button">Remarks on this page: {pageKey}</button>
  ),
}));

const id = (n: number) =>
  `e2e56000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const BRAND = { id: id(91), slug: "demo-foods", name: "Demo Foods" };
const NUMBERS: Numbers = {
  site_id: id(1),
  search_to: "2026-12-22",
  search_days: 27,
  clicks: 125_000,
  impressions: 0,
  avg_position: 3,
  clicks_before: 150_000,
  impressions_before: null,
  avg_position_before: 8,
  visits_to: null,
  visits_days: 0,
  sessions: null,
  conversions: null,
  sessions_before: null,
  conversions_before: null,
  keywords: 3,
  keywords_at_target: 1,
  keywords_unknown: 1,
  issues_open: 2,
  issues_overdue: 1,
};
const SITE: SiteRow = {
  id: id(1),
  brand_id: BRAND.id,
  brand: BRAND,
  domain: "demo-foods.test",
  gsc_property: "sc-domain:demo-foods.test",
  ga4_property_id: "123456789",
  owner_id: null,
  owner: null,
  gsc_synced_at: "2026-12-24T21:03:00Z",
  gsc_error: null,
  ga4_synced_at: null,
  ga4_error: "http_403",
  numbers: NUMBERS,
  priorities: [],
  links: [],
};
const PRIORITY = {
  id: id(31),
  title: "Fix crawl errors",
  due_on: "2026-12-30",
  owner_id: id(72),
  owner: { id: id(72), name: "Imran F." },
};
const REF = {
  id: SITE.id,
  domain: SITE.domain,
  gsc_property: SITE.gsc_property,
  brand_id: BRAND.id,
  brand: BRAND,
};
const KEYWORD: Keyword = {
  id: id(21),
  site: REF,
  keyword: "<b>demo snacks</b>",
  target_position: 5,
  current_position: 8,
  last_checked_on: "2026-12-22",
  url: "javascript:alert(1)",
  priority: true,
  active: true,
};
const ISSUE: Issue = {
  id: id(31),
  site: REF,
  title: "Slow pages",
  severity: "high",
  priority: true,
  agreed_for_month: "2026-12-01",
  status: "open",
  owner_id: id(72),
  owner: { id: id(72), name: "Imran F." },
  due_on: "2020-01-06",
  found_on: "2020-01-01",
  fixed_on: null,
};
const NO_ACCESS = "You do not have access to this";
const LEAD = { write: true, lead: true };
const EMPLOYEE = { write: true, lead: false };

beforeEach(() => {
  requireMe.mockReset();
  requireMe.mockResolvedValue(meFor("team_lead", "seo"));
  for (const load of Object.values(data)) load.mockReset();
  server.sent.length = 0;
  server.ask = undefined;
  data.loadSites.mockResolvedValue([SITE]);
  data.loadSiteRights.mockResolvedValue(LEAD);
  data.canAddSites.mockResolvedValue(true);
  data.loadKeywords.mockResolvedValue([KEYWORD]);
  data.loadIssues.mockResolvedValue([ISSUE]);
  data.loadKeyword.mockResolvedValue(KEYWORD);
  data.loadIssue.mockResolvedValue(ISSUE);
  data.loadClicks.mockResolvedValue(new Map([["2026-12-22", 0]]));
  choices.loadCampaignOptions.mockResolvedValue({
    brands: [{ id: BRAND.id, label: BRAND.name }],
    owners: [{ id: id(71), label: "Leela F." }],
  });
});
afterEach(cleanup);

/** The test renderer cannot run the async tab panels, so they are awaited first. */
async function settle(node: React.ReactNode): Promise<React.ReactNode> {
  if (Array.isArray(node))
    return Promise.all(
      node.map(async (child, i) => (
        <React.Fragment key={i}>{await settle(child)}</React.Fragment>
      )),
    );
  if (!React.isValidElement<{ children?: React.ReactNode }>(node)) return node;
  const type = node.type;
  if (typeof type === "function" && type.constructor.name === "AsyncFunction")
    return settle(
      await (type as (props: object) => Promise<React.ReactNode>)(node.props),
    );
  if (node.props.children === undefined) return node;
  return React.cloneElement(node, undefined, await settle(node.props.children));
}
const list = async (params: Record<string, string> = {}) =>
  render(
    <>
      {await settle(await SeoPage({ searchParams: Promise.resolve(params) }))}
    </>,
  );
const at = (n: number) => ({ params: Promise.resolve({ id: id(n) }) });
const cells = (table: string) =>
  within(
    within(screen.getByRole("table", { name: table })).getAllByRole("row")[1],
  )
    .getAllByRole("cell")
    .map((c) => c.textContent);
const inputs = (form: string) =>
  [
    ...screen
      .getByRole("form", { name: form })
      .querySelectorAll<HTMLInputElement>("[name]"),
  ]
    .map((i) => i.name)
    .filter((name) => !name.startsWith("was:"));

describe("/agency/seo", () => {
  it.each([
    "hr",
    "talent",
    "finance",
    "sales_exec",
    "sales_ops",
    "portal_admin",
  ] as const)("is not for %s (docs/04 §3)", async (role) => {
    requireMe.mockResolvedValue(meFor(role));
    await list();
    expect(screen.getByRole("heading", { name: NO_ACCESS })).toBeVisible();
    for (const load of Object.values(data)) expect(load).not.toHaveBeenCalled();
  });

  const SITES = "Websites, the last 28 days with data";

  it("has the seven columns of the design, with the date of the numbers and what was read of them", async () => {
    data.loadSites.mockResolvedValue([
      { ...SITE, priorities: [PRIORITY, { ...PRIORITY, id: id(32) }] },
    ]);
    await list();
    expect(cells(SITES).slice(0, 6)).toEqual([
      "Demo Foodsdemo-foods.test",
      expect.stringMatching(
        /^1,25,000Worse, \u221217%, was 1,50,000to .*22 Dec.*27 of 28 days have data$/,
      ),
      "1 of 31 without a positionaverage position 3.0",
      "22 open in all1 overdue",
      expect.stringMatching(/^Fix crawl errorsImran F\., due .*30 Dec/),
      "GAGoogle Analytics (opens in a new tab)SCSearch Console (opens in a new tab)",
    ]);
    expect(
      screen.getByRole("link", { name: "Fix crawl errors" }),
    ).toHaveAttribute("href", `/agency/seo/issues/${id(31)}`);
    expect(
      screen.getByRole("button", { name: "Remarks on demo-foods.test" }),
    ).toHaveAttribute(
      "data-key",
      `brand|${BRAND.id}|seo_site:${SITE.id}|/agency/seo/sites/${SITE.id}`,
    );
    expect(screen.getByRole("link", { name: "Add website" })).toBeVisible();
    expect(screen.getByText("Remarks on this page: seo")).toBeVisible();
  });

  it("a website that was never read says so, and a real 0 is 0", async () => {
    data.loadSites.mockResolvedValue([
      {
        ...SITE,
        brand: null,
        gsc_property: null,
        ga4_property_id: null,
        numbers: null,
      },
    ]);
    await list();
    const row = cells(SITES);
    expect(row[0]).not.toBe("demo-foods.test");
    expect(row.slice(1, 6)).toEqual([
      "No data yetSearch Console: Not set up",
      "Not loaded",
      "0",
      "No issue open",
      "No link saved",
    ]);
    cleanup();
    data.loadSites.mockResolvedValue([
      { ...SITE, numbers: { ...NUMBERS, clicks: 0, clicks_before: 0 } },
    ]);
    await list();
    expect(cells(SITES)[1]).toMatch(/^0The same, was 0/);
    // Issues are open, but nobody said which come first.
    expect(cells(SITES)[4]).toBe("No issue is marked as priority");
  });

  it("filters and orders keywords from the URL; what is typed there and is not known is ignored", async () => {
    const better = {
      ...KEYWORD,
      id: id(22),
      keyword: "a better one",
      current_position: 3,
    };
    const unknown = {
      ...KEYWORD,
      id: id(23),
      keyword: "a new one",
      current_position: null,
      last_checked_on: null,
    };
    data.loadKeywords.mockResolvedValue([unknown, KEYWORD, better]);
    const shown = () =>
      within(screen.getByRole("table", { name: "Keywords" }))
        .getAllByRole("link")
        .map((l) => l.textContent);
    await list({ tab: "keywords", state: "x' or 1=1", sort: "nope" });
    // 3 comes before 8; no position comes last. The text is text, not HTML.
    expect(shown()).toEqual([
      "a better one",
      "<b>demo snacks</b>",
      "a new one",
    ]);
    expect(screen.getAllByText("At target")).toHaveLength(1);
    cleanup();
    await list({ tab: "keywords", state: "below" });
    expect(shown()).toEqual(["<b>demo snacks</b>"]);
    expect(cells("Keywords").slice(1, 6)).toEqual([
      "8.0",
      "5",
      "Below target",
      expect.stringContaining("22 Dec"),
      "Yes",
    ]);
    cleanup();
    await list({ tab: "keywords", state: "off" });
    expect(data.loadKeywords).toHaveBeenLastCalledWith(null, "off");
  });

  it("a keyword that is not found any more is neither at target nor without a history", async () => {
    data.loadKeywords.mockResolvedValue([
      {
        ...KEYWORD,
        current_position: null,
        last_checked_on: "2020-05-01",
      },
    ]);
    await list({ tab: "keywords" });
    expect(cells("Keywords").slice(1, 5)).toEqual([
      "None",
      "5",
      "Not found since Fri 1 May 2020",
      "Fri 1 May 2020",
    ]);
    expect(screen.queryByText("At target")).toBeNull();
  });

  it("says that a list is cut, also when nothing in it matches", async () => {
    const many = Array.from({ length: 1000 }, (_, i) => ({
      ...KEYWORD,
      id: id(1000 + i),
      current_position: 1,
    }));
    data.loadKeywords.mockResolvedValue(many);
    await list({ tab: "keywords", state: "below" });
    expect(screen.getByText("No keywords match this filter")).toBeVisible();
    expect(screen.getByRole("status")).toHaveTextContent(
      /first 1000, from A to Z/,
    );
    expect(data.loadKeywords).toHaveBeenLastCalledWith(null, "below");
  });

  it("lists issues with their owner, status and due date", async () => {
    await list({ tab: "issues" });
    expect(data.loadIssues.mock.calls[0][1]).toBe("open");
    expect(cells("Issues").slice(0, 6)).toEqual([
      "Slow pagesdemo-foods.test · Demo Foods",
      "High",
      "Open",
      "Imran F.",
      expect.stringMatching(/6 Jan 2020, overdue$/),
      "Dec 2026 Priority",
    ]);
    cleanup();
    data.loadIssues.mockResolvedValue([
      {
        ...ISSUE,
        owner: null,
        owner_id: null,
        due_on: null,
        agreed_for_month: null,
        priority: false,
      },
    ]);
    await list({ tab: "issues", state: "closed" });
    expect(cells("Issues").slice(3, 6)).toEqual([
      "No owner yet",
      "No due date",
      "Not agreed yet ",
    ]);
  });

  it.each([
    ["sites", "loadSites", "The websites could not be loaded"],
    ["keywords", "loadKeywords", "The keywords could not be loaded"],
    ["issues", "loadIssues", "The issues could not be loaded"],
  ] as const)(
    "says when the %s could not be loaded, not that there are none",
    async (tab, load, words) => {
      data[load].mockResolvedValue(null);
      await list({ tab });
      expect(screen.getByText(new RegExp(words))).toBeVisible();
    },
  );
});

describe("a website's page", () => {
  const open = async (params: Record<string, string> = {}) =>
    render(
      <>
        {await settle(
          await SitePage({ ...at(1), searchParams: Promise.resolve(params) }),
        )}
      </>,
    );

  it("shows how each source stands, and every form to the Team Lead", async () => {
    await open();
    expect(screen.getByText("Connected")).toBeVisible();
    expect(screen.getByText("Google gives no access yet")).toBeVisible();
    expect(screen.queryByText("http_403")).toBeNull();
    expect(inputs("Add a keyword")).toEqual([
      "site_id",
      "keyword",
      "url",
      "target_position",
      "priority",
    ]);
    expect(inputs("Add an issue")).toContain("due_on");
    expect(inputs("Change the website")).toEqual([
      "id",
      "domain",
      "gsc_property",
      "ga4_property_id",
      "owner_id",
    ]);
  });

  it("shows the numbers with what they were, and a bar or a gap for each of the 28 days", async () => {
    await open();
    const region = screen.getByRole("region", { name: "Last 28 days" });
    expect(within(region).getByText("Worse, was 1,50,000")).toBeVisible();
    expect(within(region).getByText("Better, was 8.0")).toBeVisible();
    // Impressions were read and are 0; sessions and key events were not.
    expect(within(region).getByText("0")).toBeVisible();
    expect(within(region).getAllByText("No data yet")).toHaveLength(3);
    expect(data.loadClicks).toHaveBeenCalledWith(
      SITE.id,
      "2026-11-25",
      "2026-12-22",
    );
    const days = within(
      screen.getByRole("region", { name: "Clicks, day by day" }),
    )
      .getAllByRole("row", { hidden: true })
      .slice(1)
      .map((row) => row.lastChild!.textContent);
    expect(days).toHaveLength(28);
    expect(days.at(-1)).toBe("0");
    expect(days[0]).toBe("No data for this day");
  });

  it("gives the Employee only the fields that are theirs", async () => {
    requireMe.mockResolvedValue(meFor("employee", "seo"));
    data.loadSiteRights.mockResolvedValue(EMPLOYEE);
    await open();
    expect(inputs("Add a keyword")).toEqual(["site_id", "keyword", "url"]);
    expect(inputs("Add an issue")).toEqual(["site_id", "title", "found_on"]);
    expect(
      screen.queryByRole("form", { name: "Change the website" }),
    ).toBeNull();
    expect(choices.loadCampaignOptions).not.toHaveBeenCalled();
  });

  it("gives a reader no form, and says when the rights are not known", async () => {
    data.loadSiteRights.mockResolvedValue({ write: false, lead: false });
    await open();
    expect(screen.queryByRole("form")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    cleanup();
    data.loadSiteRights.mockResolvedValue(null);
    await open();
    expect(screen.queryByRole("form")).toBeNull();
    expect(screen.getByRole("alert")).toHaveTextContent(/could not be checked/);
  });

  it("shows closed issues and keywords taken off when asked", async () => {
    await open({ show: "closed" });
    expect(data.loadIssues.mock.calls[0][1]).toBe("closed");
    cleanup();
    data.loadKeywords.mockResolvedValue([{ ...KEYWORD, active: false }]);
    await open({ show: "off" });
    expect(data.loadKeywords).toHaveBeenLastCalledWith({ site: id(1) }, "off");
    expect(screen.getByRole("table", { name: "Keywords" })).toBeVisible();
  });

  it("keeps what was typed when a new keyword is refused", async () => {
    await open();
    const form = screen.getByRole("form", { name: "Add a keyword" });
    fireEvent.change(within(form).getByLabelText("Keyword"), {
      target: { value: "new word" },
    });
    fireEvent.change(within(form).getByLabelText("Target position"), {
      target: { value: "3" },
    });
    fireEvent.submit(form);
    await waitFor(() =>
      expect(within(form).getByRole("alert")).toHaveTextContent("Refused"),
    );
    expect(server.sent[0]).toMatchObject({
      site_id: id(1),
      keyword: "new word",
      target_position: "3",
    });
    expect(within(form).getByLabelText("Keyword")).toHaveValue("new word");
    expect(within(form).getByLabelText("Target position")).toHaveValue("3");
  });

  it("asks before a property loses its numbers, and sends the answer with the same values", async () => {
    server.ask = { question: "Empty them?", value: "demo-foods.test  " };
    await open();
    const form = screen.getByRole("form", { name: "Change the website" });
    const box = within(form).getByLabelText(
      "Google Analytics property ID (optional)",
    );
    fireEvent.change(box, { target: { value: "" } });
    fireEvent.submit(form);
    expect(await within(form).findByRole("alert")).toHaveTextContent(
      "Empty them?",
    );
    fireEvent.click(
      within(form).getByRole("button", { name: "Yes, empty them and save" }),
    );
    await waitFor(() => expect(server.sent).toHaveLength(2));
    expect(server.sent[0].confirm).toBeUndefined();
    expect(server.sent[1]).toMatchObject({
      confirm: "demo-foods.test  ",
      ga4_property_id: "",
      "was:ga4_property_id": "123456789",
    });
  });

  it("says when Google Analytics answers but shows no visits to this website", async () => {
    const read = { ...SITE, ga4_synced_at: "2026-12-24", ga4_error: null };
    data.loadSites.mockResolvedValue([read]);
    await open();
    expect(
      screen.getByText(/shows no search visits to demo-foods\.test/),
    ).toBeVisible();
    cleanup();
    data.loadSites.mockResolvedValue([
      { ...read, numbers: { ...NUMBERS, visits_to: "2026-12-24" } },
    ]);
    await open();
    expect(screen.queryByText(/shows no search visits/)).toBeNull();
  });

  it("is the same panel for a website that is missing or not shared", async () => {
    data.loadSites.mockResolvedValue([]);
    await open();
    expect(
      screen.getByRole("heading", { name: "This website is not available" }),
    ).toBeVisible();
  });
});

describe("a keyword's and an issue's page", () => {
  it("a keyword: position with its days, an unsafe link is not a link, and no box for the position", async () => {
    render(await KeywordPage(at(21)));
    expect(
      screen.getByText(/^8\.0, the average of the 7 days to .*22 Dec/),
    ).toBeVisible();
    expect(screen.getByText("5 or better")).toBeVisible();
    expect(screen.getByText("Not set")).toBeVisible();
    expect(document.querySelector('a[href^="javascript"]')).toBeNull();
    expect(inputs("Change the keyword")).not.toContain("current_position");
  });

  it("without Search Console the position is typed, also by the Employee", async () => {
    data.loadSiteRights.mockResolvedValue(EMPLOYEE);
    data.loadKeyword.mockResolvedValue({
      ...KEYWORD,
      site: { ...REF, gsc_property: null },
    });
    render(await KeywordPage(at(21)));
    expect(screen.getByText(/^8\.0, typed on/)).toBeVisible();
    expect(inputs("Change the keyword")).toEqual([
      "id",
      "keyword",
      "url",
      "current_position",
    ]);
    // Empty, so that the same number can be typed again and is today's.
    const box = screen.getByLabelText("Position today (optional)");
    expect(box).toHaveValue("");
    expect(box).toHaveAccessibleDescription(/The last one was 8, on .*22 Dec/);
  });

  it("an issue: the Employee changes the status and the days, the Team Lead the rest", async () => {
    render(await IssuePage(at(31)));
    expect(inputs("Change the issue")).toEqual([
      "id",
      "status",
      "fixed_on",
      "title",
      "found_on",
      "severity",
      "owner_id",
      "due_on",
      "agreed_for_month",
      "priority",
    ]);
    // Somebody who left the list of people to choose from stays the owner.
    expect(screen.getByLabelText("Owner (optional)")).toHaveValue(id(72));
    cleanup();
    data.loadSiteRights.mockResolvedValue(EMPLOYEE);
    render(await IssuePage(at(31)));
    expect(inputs("Change the issue")).toEqual([
      "id",
      "status",
      "fixed_on",
      "title",
      "found_on",
    ]);
  });

  it("an address that is no id asks the database nothing", async () => {
    render(await IssuePage({ params: Promise.resolve({ id: "1 or 1=1" }) }));
    expect(data.loadIssue).not.toHaveBeenCalled();
    expect(
      screen.getByRole("heading", { name: "This issue is not available" }),
    ).toBeVisible();
  });
});

describe("an open form when the keyword changes underneath", () => {
  const form = (row: Keyword) => (
    <KeywordForm
      id={row.id}
      start={keywordStart(row)}
      lead
      typed={false}
      last=""
    />
  );
  it("keeps what was typed and the values it was opened with, until the new ones are loaded", async () => {
    const view = render(form(KEYWORD));
    const target = () => screen.getByLabelText("Target position");
    fireEvent.change(target(), { target: { value: "2" } });
    view.rerender(form({ ...KEYWORD, target_position: 7 }));
    expect(target()).toHaveValue("2");
    fireEvent.submit(screen.getByRole("form"));
    await waitFor(() => expect(server.sent).toHaveLength(1));
    // The action compares this with the row: 5 is not 7, so it refuses.
    expect(server.sent[0]).toMatchObject({
      target_position: "2",
      "was:target_position": "5",
    });
    fireEvent.click(
      await screen.findByRole("button", { name: "Load the new values" }),
    );
    expect(target()).toHaveValue("7");
  });
});

describe("adding a website", () => {
  it("is for the lead side only", async () => {
    render(await NewSitePage());
    expect(inputs("Add website")[0]).toBe("brand_id");
    cleanup();
    data.canAddSites.mockResolvedValue(false);
    render(await NewSitePage());
    expect(screen.queryByRole("form")).toBeNull();
    expect(screen.getByRole("heading", { name: NO_ACCESS })).toBeVisible();
  });
});

describe("the brand's SEO tab", () => {
  const tab = async () => render(<>{await BrandSeo({ brand: BRAND })}</>);
  it("shows this brand's websites, keywords and open issues", async () => {
    await tab();
    expect(data.loadSites).toHaveBeenCalledWith({ brand: BRAND.id });
    expect(data.loadKeywords).toHaveBeenCalledWith({ brand: BRAND.id }, "all");
    for (const name of ["Keywords", "Issues"])
      expect(screen.getByRole("table", { name })).toBeVisible();
    expect(screen.queryByRole("columnheader", { name: "Brand" })).toBeNull();
  });
  it("says when there is no website, and is empty for a role without the module", async () => {
    data.loadSites.mockResolvedValue([]);
    await tab();
    expect(screen.getByText("No website yet")).toBeVisible();
    cleanup();
    requireMe.mockResolvedValue(meFor("finance"));
    data.loadSites.mockClear();
    const { container } = await tab();
    expect(container).toBeEmptyDOMElement();
    expect(data.loadSites).not.toHaveBeenCalled();
  });
});
