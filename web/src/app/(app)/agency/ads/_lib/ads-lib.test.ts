import { describe, expect, it } from "vitest";
import { APP_ROLES } from "@/lib/enums";
import {
  type Account,
  accountNumber,
  type AccountState,
  addUp,
  adsAccess,
  awaited,
  costPer,
  ctr,
  entersAccounts,
  fatigueText,
  groups,
  moneyText,
  periodOf,
  platformLink,
  readNumber,
  roas,
  roasText,
  type Row,
  type Sums,
  type Total,
  versionOf,
  whyNoTotal,
} from "./model";

// Fictional (G-13).
const sums = (over: Partial<Sums> = {}): Sums => ({
  spend: 0,
  impressions: 0,
  clicks: 0,
  results: 0,
  leads: 0,
  purchases: 0,
  revenue: 0,
  ...over,
});
const account = (over: Partial<Account> = {}): Account => ({
  id: "a1",
  brand_id: "b1",
  platform: "meta",
  external_id: "123456789",
  name: "Demo Foods",
  currency: "INR",
  time_zone: "Asia/Kolkata",
  connection_status: "connected",
  objective: "sales",
  daily_cap: null,
  monthly_budget: null,
  roas_floor: null,
  cpl_target: null,
  cpa_target: null,
  owner_id: null,
  last_synced_at: "2026-12-26T06:00:00Z",
  last_error: null,
  history_read_at: "2026-12-01T00:00:00Z",
  archived_at: null,
  brand: { slug: "demo-foods", name: "Demo Foods" },
  owner: null,
  ...over,
});
const total = (over: Partial<Total> = {}): Total => ({
  ...sums(),
  ad_account_id: "a1",
  campaign_id: null,
  period: "last_7",
  first_day: "2026-12-19",
  last_day: "2026-12-25",
  complete: true,
  ...over,
});
const row = (a: Partial<Account>, t: Partial<Total> | null): Row => ({
  account: account(a),
  state: null,
  total: t && total(t),
});

describe("ratios are sum over sum (G-11)", () => {
  // Day 1: 1,000 rupees spent for 5,000. Day 2: 9,000 for 9,000.
  const days = [
    sums({
      spend: 100000,
      revenue: 500000,
      clicks: 50,
      impressions: 1000,
      purchases: 5,
    }),
    sums({
      spend: 900000,
      revenue: 900000,
      clicks: 950,
      impressions: 99000,
      purchases: 9,
    }),
  ];
  const average = (values: (number | null)[]) =>
    values.reduce<number>((all, v) => all + (v ?? 0), 0) / values.length;

  it("ROAS of two days is 1.40, where the average of the days says 3.00", () => {
    expect(roas(addUp(days))).toBe(140);
    expect(average(days.map(roas))).toBe(300);
  });

  it("CTR and cost per purchase the same way", () => {
    expect(ctr(addUp(days))).toBe(100); // 1.00%
    expect(average(days.map(ctr))).toBe(298);
    expect(costPer(1000000, 14)).toBe(71429);
    expect(average(days.map((d) => costPer(d.spend, d.purchases)))).toBe(60000);
  });

  it("the same for accounts of one platform and currency", () => {
    const [g] = groups([
      row({ id: "a1" }, days[0]),
      row({ id: "a2" }, days[1]),
    ]);
    expect(roas(g.sales)).toBe(140);
    expect(g.all.spend).toBe(1000000);
  });
});

describe("what is not known is never 0 (G-10)", () => {
  it("one unknown sum makes the whole unknown, not smaller", () => {
    const all = addUp([
      sums({ spend: 5, clicks: 1 }),
      sums({ spend: null, clicks: 2 }),
    ]);
    expect(all.spend).toBeNull();
    expect(all.clicks).toBe(3);
    expect(addUp([]).spend).toBeNull();
  });

  it("no ratio without something to divide by", () => {
    expect(roas(sums({ revenue: 5 }))).toBeNull();
    expect(roas(sums({ spend: 5, revenue: null }))).toBeNull();
    expect(ctr(sums())).toBeNull();
    expect(costPer(500, 0)).toBeNull();
    expect(costPer(null, 3)).toBeNull();
    expect(roasText(null)).toBe("—");
  });

  it("says why there is nothing", () => {
    const state = { last_day: "2026-12-22", up_to_date: false } as AccountState;
    const waiting = account({
      connection_status: "request_sent",
      last_synced_at: null,
    });
    expect(awaited(waiting)).toBe(true);
    expect(whyNoTotal(waiting, total({ complete: false }), state)).toBe(
      "Nothing read yet",
    );
    expect(whyNoTotal(account(), total(), state)).toBeNull();
    expect(whyNoTotal(account(), total({ complete: false }), state)).toBe(
      "Data incomplete, read to Tue 22 Dec",
    );
    expect(
      whyNoTotal(
        account({ history_read_at: null }),
        total({ complete: false }),
        { ...state, up_to_date: true },
      ),
    ).toBe("The first 35 days are still being read");
    expect(
      whyNoTotal(
        account(),
        total({
          complete: false,
          first_day: "2027-01-01",
          last_day: "2026-12-31",
        }),
        state,
      ),
    ).toBe("No whole day yet");
    expect(whyNoTotal(account(), null, null)).toBe("Could not be loaded");
    expect(moneyText(account({ currency: "USD" }), null)).toBe(
      "Not shown: the account is in USD",
    );
    expect(moneyText(account(), null)).toBe("data incomplete");
    expect(moneyText(account(), 0)).toBe("₹0");
  });
});

describe("exact numbers", () => {
  it("cuts ROAS, so 1.999 does not look like 2.00", () => {
    expect(roasText(roas(sums({ spend: 1000000, revenue: 1999900 })))).toBe(
      "1.99×",
    );
    expect(roasText(roas(sums({ spend: 1000000, revenue: 1150000 })))).toBe(
      "1.15×",
    );
  });

  it("divides by a part of a conversion, and by very large sums", () => {
    expect(costPer(10000, 2.5)).toBe(4000);
    expect(
      roas(sums({ spend: 900719925474099, revenue: 9007199254740990 })),
    ).toBe(1000);
  });
});

describe("groups", () => {
  it("never adds platforms or currencies together", () => {
    const all = groups([
      row({ id: "a1" }, { spend: 100 }),
      row({ id: "a2", platform: "google" }, { spend: 200 }),
      row({ id: "a3", currency: "USD" }, { spend: null, clicks: 7 }),
      row({ id: "a4" }, { spend: 50 }),
    ]);
    expect(
      all.map((g) => [g.platform, g.currency, g.accounts, g.all.spend]),
    ).toEqual([
      ["meta", "INR", 2, 150],
      ["meta", "USD", 1, null],
      ["google", "INR", 1, 200],
    ]);
  });

  it("counts out an account that was not read, and says so; archived ones are not in it", () => {
    const [g, ...more] = groups([
      row({ id: "a1" }, { spend: 100 }),
      row({ id: "a2" }, { spend: null, complete: false }),
      row({ id: "a3" }, null),
      row({ id: "a4", archived_at: "2026-12-01T00:00:00Z" }, { spend: 1 }),
    ]);
    expect(more).toEqual([]);
    expect([g.accounts, g.counted, g.all.spend]).toEqual([3, 1, 100]);
  });

  it("ROAS is of the sales accounts only, cost per lead of the lead accounts", () => {
    const [g] = groups([
      row({ id: "a1" }, { spend: 100, revenue: 300 }),
      row({ id: "a2", objective: "leads" }, { spend: 900, leads: 3 }),
      row({ id: "a3", objective: null }, { spend: 5000 }),
    ]);
    expect(roas(g.sales)).toBe(300);
    expect(costPer(g.leads.spend, g.leads.leads)).toBe(300);
    expect([g.salesAccounts, g.leadsAccounts, g.all.spend]).toEqual([
      1, 1, 6000,
    ]);
  });
});

describe("the account's number", () => {
  it("takes digits only and says what to enter instead", () => {
    const error = (platform: string, text: string) => {
      const read = readNumber(platform, text);
      return "error" in read ? read.error : read.value;
    };
    expect(error("meta", " 123456789 ")).toBe("123456789");
    expect(error("meta", "act_123456789")).toBe(
      'Leave out "act_" and enter only the digits: 123456789.',
    );
    expect(error("meta", "ACT=123456789")).toContain("123456789.");
    expect(error("google", "123-456-7890")).toBe(
      "Enter only the digits, without dashes or spaces: 1234567890.",
    );
    expect(error("google", "123 456 7890")).toContain("1234567890.");
    expect(error("google", "123456789")).toBe(
      "A Google Ads account number has 10 digits.",
    );
    expect(error("google", "1234567890")).toBe("1234567890");
    for (const bad of ["", "abc", "0123", "act_", "12.5", "<b>"])
      expect(error("meta", bad)).toMatch(/digits/);
  });

  it("shows Google's with dashes and links to the platform without letting a name in", () => {
    expect(
      accountNumber({ platform: "google", external_id: "1234567890" }),
    ).toBe("123-456-7890");
    expect(accountNumber({ platform: "meta", external_id: "1234567890" })).toBe(
      "1234567890",
    );
    expect(
      platformLink({ platform: "meta", external_id: "12&x=1" }, "7&y").href,
    ).toBe(
      "https://adsmanager.facebook.com/adsmanager/manage/campaigns?act=12%26x%3D1&selected_campaign_ids=7%26y",
    );
  });
});

describe("words and access", () => {
  it("fatigue", () => {
    expect(
      fatigueText({
        frequency_7d: 3.62,
        ctr_change_pct: -41.4,
        fatigued: true,
      }),
    ).toBe("Fatigued: seen 3.6 times, CTR down 41%");
    expect(
      fatigueText({ frequency_7d: 1.2, ctr_change_pct: 5, fatigued: false }),
    ).toBe("Seen 1.2 times, CTR up 5%");
    expect(
      fatigueText({ frequency_7d: 1.2, ctr_change_pct: -0.2, fatigued: false }),
    ).toBe("Seen 1.2 times, CTR unchanged");
    expect(
      fatigueText({ frequency_7d: null, ctr_change_pct: -50, fatigued: null }),
    ).toBe("Not known");
  });

  it("who has the page and who enters accounts (docs/04 §3)", () => {
    expect(APP_ROLES.filter((r) => !adsAccess(r))).toEqual(
      APP_ROLES.filter((r) =>
        [
          "sales_exec",
          "sales_ops",
          "hr",
          "talent",
          "finance",
          "portal_admin",
        ].includes(r),
      ),
    );
    expect(APP_ROLES.filter(entersAccounts).sort()).toEqual([
      "business_head",
      "digital_marketing_head",
      "employee",
      "founder",
      "team_lead",
    ]);
  });

  it("an unknown period is the last 7 days", () => {
    expect([periodOf("month"), periodOf("ever"), periodOf(undefined)]).toEqual([
      "month",
      "last_7",
      "last_7",
    ]);
  });

  it("a version is the fields themselves, so the sync's hourly stamp does not make a form old", () => {
    const a = { daily_cap: 5, roas_floor: 2.5, updated_at: "1" };
    expect(versionOf(a, ["daily_cap", "roas_floor", "owner_id"])).toBe(
      "[5,2.5,null]",
    );
    expect(versionOf({ ...a, updated_at: "2" }, ["daily_cap"])).toBe(
      versionOf(a, ["daily_cap"]),
    );
  });
});
