import { describe, expect, it } from "vitest";
import { ENUM_VALUES } from "@/lib/enums";
import { seoErrorMessage } from "./errors";
import {
  change,
  isOverdue,
  keywordMatches,
  noPosition,
  percentText,
  type Numbers,
  seoAccess,
  sortKeywords,
  sortSites,
  sourceState,
  toolLinks,
} from "./model";
import {
  issueSchema,
  keywordSchema,
  newIssueSchema,
  newKeywordSchema,
  siteSchema,
} from "./schema";

const ID = "e2e56000-0000-4000-8000-000000000001";

describe("who opens SEO (docs/04 §3)", () => {
  it("is the readers of the agency's work, and nobody else", () => {
    expect(ENUM_VALUES.app_role.filter((r) => !seoAccess(r)).sort()).toEqual([
      "finance",
      "hr",
      "portal_admin",
      "sales_exec",
      "sales_ops",
      "talent",
    ]);
  });
});

describe("the change in percent", () => {
  it("has its sign, and is not there when there is nothing to divide by", () => {
    expect(percentText(117, 100)).toBe("+17%");
    expect(percentText(125_000, 150_000)).toBe("\u221217%");
    expect(percentText(5, 5)).toBeNull();
    expect(percentText(5, 0)).toBeNull();
    expect(percentText(5, null)).toBeNull();
    expect(percentText(null, 5)).toBeNull();
  });
});

describe("where the tools open", () => {
  const saved = (kind: "search_console" | "google_analytics") => ({
    id: kind,
    kind,
    url: `https://saved.test/${kind}`,
  });
  const links = [saved("search_console"), saved("google_analytics")];

  it("is the website's own property, then the brand's saved link, then nowhere", () => {
    const site = { id: ID, links };
    expect(
      toolLinks({
        ...site,
        gsc_property: "https://www.example.com/",
        ga4_property_id: "123456789",
      }).map((l) => l.url),
    ).toEqual([
      "https://search.google.com/search-console?resource_id=https%3A%2F%2Fwww.example.com%2F",
      "https://analytics.google.com/analytics/web/#/p123456789/reports",
    ]);
    const without = { ...site, gsc_property: null, ga4_property_id: null };
    expect(toolLinks(without)).toEqual(links);
    expect(toolLinks({ ...without, links: [] })).toEqual([]);
  });
});

describe("a position is better the lower it is", () => {
  it("3 after 8 is better, 8 after 3 is worse; for clicks it is the other way", () => {
    expect(change(3, 8, "lower")).toBe("better");
    expect(change(8, 3, "lower")).toBe("worse");
    expect(change(300, 800, "higher")).toBe("worse");
    expect(change(800, 300, "higher")).toBe("better");
    expect(change(5, 5, "lower")).toBe("same");
    // Nothing to compare with is not "from 0".
    expect(change(5, null, "higher")).toBeNull();
    expect(change(null, 5, "higher")).toBeNull();
  });

  const k = (
    keyword: string,
    current_position: number | null,
    target_position = 10,
  ) => ({
    keyword,
    current_position,
    target_position,
    active: true,
    priority: false,
  });
  const rows = [k("d", null), k("b", 8), k("c", 30, 3), k("a", 3), k("e", 3)];
  const order = (sort: "position" | "gap" | "keyword") =>
    sortKeywords(rows, sort)
      .map((r) => r.keyword)
      .join("");

  it("sorts 3 before 8, and a keyword without a position last", () => {
    expect(order("position")).toBe("aebcd");
    expect(order("gap")).toBe("cbaed");
    expect(order("keyword")).toBe("abcde");
  });

  it("filters: at 10 with target 10 is at target; no position is neither", () => {
    const below = (p: number | null) => keywordMatches(k("x", p), "below");
    expect([below(10), below(10.1), below(null)]).toEqual([false, true, false]);
    expect(keywordMatches(k("x", null), "none")).toBe(true);
    const off = { ...k("x", 1), active: false };
    expect([keywordMatches(off, "all"), keywordMatches(off, "off")]).toEqual([
      false,
      true,
    ]);
  });

  it("sorts websites the same way, without data last", () => {
    const site = (
      domain: string,
      brand: string | null,
      avg_position: number | null,
      clicks: number | null,
    ) => ({
      domain,
      brand: brand ? { name: brand } : null,
      numbers: { avg_position, clicks } as Numbers,
    });
    const sites = [
      site("none", "B", null, null),
      site("eight", "C", 8, 900),
      site("hidden", null, 9, 5),
      site("three", "D", 3, 10),
    ];
    const by = (sort: "brand" | "position" | "clicks") =>
      sortSites(sites, sort).map((s) => s.domain);
    expect(by("position")).toEqual(["three", "eight", "hidden", "none"]);
    expect(by("clicks")).toEqual(["eight", "three", "hidden", "none"]);
    expect(by("brand")).toEqual(["none", "eight", "three", "hidden"]);
  });
});

describe("the state of a source", () => {
  it.each([
    [null, null, null, "not_set"],
    ["p", null, null, "waiting"],
    ["p", null, "http_403", "no_access"],
    ["p", "2026-12-24", "http_403", "lost"],
    ["p", null, "timeout", "failing"],
    ["p", "2026-12-24", "timeout", "failing"],
    ["p", "2026-12-24", null, "read"],
  ] as const)("%s, %s, %s is %s", (property, synced, error, state) => {
    expect(sourceState(property, synced, error)).toBe(state);
  });
});

describe("a keyword without a position", () => {
  it("was never found, or not since the day it was last found", () => {
    expect(noPosition(null)).toBe("No position yet");
    expect(noPosition("2020-05-01")).toBe("Not found since Fri 1 May 2020");
  });
});

describe("overdue", () => {
  it("is an open issue past its due day, not one due today, done, or without a due day", () => {
    const late = (
      status: "open" | "in_progress" | "fixed",
      due: string | null,
    ) => isOverdue({ status, due_on: due }, "2026-12-26");
    expect(late("open", "2026-12-25")).toBe(true);
    expect(late("in_progress", "2026-12-25")).toBe(true);
    expect(late("open", "2026-12-26")).toBe(false);
    expect(late("fixed", "2026-12-25")).toBe(false);
    expect(late("open", null)).toBe(false);
  });
});

describe("what the forms send", () => {
  const site = (domain: string, gsc_property = "", ga4_property_id = "") => {
    const parsed = siteSchema.safeParse({
      id: ID,
      domain,
      gsc_property,
      ga4_property_id,
    });
    return parsed.success
      ? [
          parsed.data.domain,
          parsed.data.gsc_property,
          parsed.data.ga4_property_id,
        ]
      : String(parsed.error.issues[0].path[0]);
  };
  it("takes a website and its properties however they were pasted", () => {
    expect(
      site(
        " https://www.Example.com/en?a=1",
        "https://WWW.example.com",
        "properties/123456789",
      ),
    ).toEqual(["example.com", "https://www.example.com/", "123456789"]);
    expect(site("example.com", "SC-Domain:Example.com")).toEqual([
      "example.com",
      "sc-domain:example.com",
      null,
    ]);
    expect(site("shop.example.com", "https://shop.example.com/En/")).toEqual([
      "shop.example.com",
      "https://shop.example.com/En/",
      null,
    ]);
  });
  it("refuses another website's property and what is no property", () => {
    for (const other of [
      "sc-domain:other.com",
      "sc-domain:notexample.com",
      "https://example.com.evil.test/",
      "example.com",
      "sc-domain:example.com/a",
      "https://example.com/a?b=1",
      "https://user:pass@example.com/",
    ])
      expect(site("example.com", other), other).toBe("gsc_property");
    expect(site("shop.example.com", "sc-domain:example.com")).toBe(
      "gsc_property",
    );
    expect(site("not a website")).toBe("domain");
    expect(site("example.com", "", "G-ABC1234")).toBe("ga4_property_id");
  });

  it("keeps a keyword as Search Console writes it, and a target from 1 to 100", () => {
    const add = (more: Record<string, string>) =>
      newKeywordSchema.safeParse({ site_id: ID, keyword: "x", ...more });
    expect(add({ keyword: "  Best  Assam TEA " }).data).toEqual({
      site_id: ID,
      keyword: "best assam tea",
      url: null,
      target_position: 10,
      priority: false,
    });
    for (const target_position of ["0", "101", "3.5", "", "x"])
      expect(add({ target_position }).success, target_position).toBe(false);
    for (const url of [
      "javascript:alert(1)",
      "https://a:b@example.com/",
      "example.com",
    ])
      expect(add({ url }).success, url).toBe(false);
    const position = (current_position: string) =>
      keywordSchema.safeParse({ id: ID, keyword: "x", current_position }).data
        ?.current_position;
    expect([position("4.5"), position(""), position("0")]).toEqual([
      4.5,
      null,
      undefined,
    ]);
  });

  it("an Employee's issue carries only the defaults of the Team Lead's fields", () => {
    expect(
      newIssueSchema.parse({ site_id: ID, title: " Slow ", found_on: "" }),
    ).toEqual({
      site_id: ID,
      title: "Slow",
      severity: "medium",
      priority: false,
      agreed_for_month: null,
      owner_id: null,
      due_on: null,
      found_on: null,
    });
    const month = (agreed_for_month: string) =>
      issueSchema.safeParse({
        id: ID,
        title: "x",
        status: "open",
        agreed_for_month,
      }).data?.agreed_for_month;
    expect([month("2026-12"), month(""), month("2026-13")]).toEqual([
      "2026-12-01",
      null,
      undefined,
    ]);
  });
});

describe("a refused write", () => {
  it("is explained in our own words, never the database's text", () => {
    const text = (code: string, message: string) =>
      seoErrorMessage({ code, message }, "website");
    expect(
      text("23505", 'duplicate key "seo_sites_gsc_property_idx" (secret.test)'),
    ).toBe("This property is on another website in the panel already.");
    expect(text("23514", 'constraint "seo_sites_domain_not_shared"')).toMatch(
      /^Many websites share this ending/,
    );
    expect(text("23505", 'duplicate key "seo_sites_domain_idx"')).toMatch(
      /on another brand/,
    );
    expect(text("23514", 'constraint "seo_sites_gsc_property_own"')).toBe(
      "This property belongs to another website.",
    );
    expect(
      text(
        "42501",
        "seo_sites: the Team Lead adds and changes a site (spec @tl)",
      ),
    ).toBe("The Team Lead adds and changes a website.");
    expect(text("42501", "row-level security for table x")).toBe(
      "You cannot make this change to this website.",
    );
    expect(text("XX000", "secret internals")).toBe(
      "The website could not be saved. Try again in a moment.",
    );
  });
});
