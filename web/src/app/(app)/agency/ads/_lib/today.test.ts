import { describe, expect, it } from "vitest";
import {
  type Account,
  type AccountState,
  needsFixing,
  roas,
  type Row,
  type Sums,
  type Total,
  whatToDo,
} from "./model";
import {
  brandsNow,
  capPct,
  lowRoas,
  type Now,
  nowOf,
  readNote,
  spendDays,
  todayOf,
  verdict,
} from "./today";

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
const row = (
  a: Partial<Account> = {},
  s: Partial<AccountState> | null = {},
): Row => ({
  account: {
    id: "a1",
    brand_id: "b1",
    platform: "meta",
    external_id: "123",
    name: null,
    currency: "INR",
    time_zone: "Asia/Kolkata",
    connection_status: "connected",
    objective: "sales",
    daily_cap: 1000,
    monthly_budget: null,
    roas_floor: null,
    cpl_target: null,
    cpa_target: null,
    owner_id: null,
    last_synced_at: "2026-12-28T06:00:00Z",
    last_error: null,
    history_read_at: "2026-12-01T00:00:00Z",
    archived_at: null,
    brand: { slug: "demo", name: "Demo" },
    owner: null,
    ...a,
  },
  state:
    s === null
      ? null
      : ({
          ad_account_id: "a1",
          today: "2026-12-28",
          last_day: "2026-12-27",
          fresh: true,
          spend_today: 500,
          spend_at: "2026-12-28T06:00:00Z",
          cap_state: null,
          ...s,
        } as AccountState),
  total: null,
});
const day = (over: Partial<Sums> = {}) => ({
  ...sums(over),
  ad_account_id: "a1",
  date: "2026-12-28",
});
const week = (over: Partial<Total> = {}): Total => ({
  ...sums({ spend: 1000, revenue: 1500 }),
  ad_account_id: "a1",
  campaign_id: null,
  period: "last_7",
  first_day: "2026-12-21",
  last_day: "2026-12-27",
  complete: true,
  ...over,
});

describe("what counts as today (G-10)", () => {
  it("read and nothing ran is a known 0; not read is not", () => {
    expect(nowOf(row({}, { spend_today: 0 }), null, null).sums?.results).toBe(
      0,
    );
    for (const old of [
      row({}, { fresh: false }),
      row({}, { spend_today: null }),
      row({}, null),
      row({ connection_status: "token_expired" }),
      row({ archived_at: "2026-12-01" }),
    ]) {
      const now = nowOf(old, day({ results: 3 }), null);
      expect([now.spent, now.sums]).toEqual([null, null]);
    }
    // The spend is known, the numbers of the day could not be read.
    const half = nowOf(row(), "failed", null);
    expect([half.spent, half.sums, half.failed]).toEqual([500, null, true]);
    // Not read by us is no failure of the page; a state that could not be loaded is.
    expect(nowOf(row({}, { fresh: false }), "failed", null).failed).toBe(false);
    expect(nowOf(row({}, null), null, null).failed).toBe(true);
  });

  it("adds the accounts that were read, and says how many were not", () => {
    const today = todayOf([
      nowOf(row(), day({ spend: 500, revenue: 1500, results: 2 }), null),
      nowOf(
        row(
          { id: "a2", daily_cap: null },
          { spend_today: 300, spend_at: "2026-12-28T04:35:00Z" },
        ),
        day({ spend: 300, revenue: 100, results: 1 }),
        null,
      ),
      nowOf(row({ id: "a3" }, { fresh: false }), day({ results: 9 }), null),
      nowOf(row({ id: "a4", currency: "USD" }), day({ results: 7 }), null),
    ]);
    expect(today).toMatchObject({
      accounts: 3,
      read: 2,
      foreign: 1,
      spent: 800,
      cap: { amount: 1000, spent: 500 },
      noCap: 1,
    });
    expect(today.sums?.results).toBe(3);
    // Sum over sum: 1,600 for 800; the average of 3.00 and 0.33 says 1.66.
    expect(roas(today.sales!)).toBe(200);
    expect(readNote(today)).toBe(
      "As of 10:05 am. 1 of 3 accounts not read today: Demo (Meta)",
    );
    expect(todayOf([]).spent).toBeNull();
  });

  it("one number that is not known makes the sum not known", () => {
    const today = todayOf([
      nowOf(row(), day({ results: 2 }), null),
      nowOf(row({ id: "a2" }), day({ results: null }), null),
    ]);
    expect(today.sums?.results).toBeNull();
    expect(today.mixed).toBe(false);
    expect(
      todayOf([
        nowOf(row(), day(), null),
        nowOf(row({ id: "a2", objective: "leads" }), day(), null),
      ]).mixed,
    ).toBe(true);
    expect(capPct({ amount: 1000, spent: 999 })).toBe(99);
  });
});

describe("one word for a brand", () => {
  const now = (
    a: Partial<Account> = {},
    s: Partial<AccountState> = {},
    w: Total | null = week({ revenue: 9000 }),
  ): Now => nowOf(row(a, s), day(), w);

  it("the worst first, and never On track for what nobody read", () => {
    const word = (...rows: Now[]) => verdict(rows).word;
    const over = now({ id: "a2", platform: "google" }, { cap_state: "over" });
    const near = now({}, { cap_state: "near" });
    const low = now({}, {}, week());
    const old = now({}, { fresh: false });
    expect(word(now(), low, near, over)).toBe("Over cap");
    expect(verdict([now(), over]).note).toBe("Google Ads");
    expect(word(now(), low, near)).toBe("Near cap");
    expect(word(now(), low, old)).toBe("Low ROAS");
    expect(word(now(), old)).toBe("Not read today");
    expect(word(now())).toBe("On track");
    expect(word(now({ currency: "USD" }))).toBe("Not in rupees");
    // What could not be loaded is neither On track nor Not read.
    expect(word(nowOf(row({}, null), null, week({ revenue: 9000 })))).toBe(
      "Could not be loaded",
    );
    expect(word(now({}, {}, null))).toBe("Not known");
    expect(word(now({ objective: "leads" }, {}, null))).toBe("On track");
  });

  it("low ROAS: sales accounts, whole days, the account's own floor or 2", () => {
    expect(lowRoas(now({}, {}, week()))).toBe(true);
    expect(lowRoas(now({ roas_floor: 1.5 }, {}, week()))).toBe(false);
    expect(lowRoas(now({ objective: "leads" }, {}, week()))).toBe(false);
    expect(lowRoas(now({}, {}, week({ complete: false })))).toBe(false);
    expect(lowRoas(now())).toBe(false);
  });

  it("one line a brand, without archived accounts", () => {
    const list = brandsNow([
      now(),
      now({ id: "a2", brand_id: "b2", brand: null }),
      now({ id: "a3" }),
      now({ id: "a4", brand_id: "b3", archived_at: "2026-12-01" }),
    ]);
    expect(list.map((b) => [b.id, b.rows.length, b.slug])).toEqual([
      ["b1", 2, "demo"],
      ["b2", 1, null],
    ]);
  });
});

describe("spend by day", () => {
  it("a day one account was not read is a gap, with how many were", () => {
    const rows = [
      nowOf(row(), null, null),
      nowOf(row({ id: "a2" }, { last_day: "2026-12-26" }), null, null),
    ];
    const spent = [
      { ad_account_id: "a1", date: "2026-12-26", spend: 70 },
      { ad_account_id: "a2", date: "2026-12-26", spend: 30 },
      { ad_account_id: "a1", date: "2026-12-27", spend: 40 },
    ];
    const dates = ["2026-12-25", "2026-12-26", "2026-12-27", "2026-12-28"];
    expect(
      spendDays(rows, spent, dates).map((d) => [d.value, d.missing]),
    ).toEqual([
      [0, "Read for 2 of 2 accounts"],
      [100, "Read for 2 of 2 accounts"],
      [null, "Read for 1 of 2 accounts"],
      [1000, "Read for 2 of 2 accounts"],
    ]);
    const fresh = [nowOf(row({ history_read_at: null }), null, null)];
    expect(spendDays(fresh, [], ["2026-12-20"])[0]).toMatchObject({
      value: null,
      missing: "Not read",
    });
  });
});

describe("an account that needs somebody", () => {
  it("says what to do, and offers no reconnect", () => {
    expect(needsFixing(row().account)).toBe(false);
    expect(whatToDo(row().account)).toBeNull();
    for (const status of [
      "request_sent",
      "token_expired",
      "access_removed",
      "payment_issue",
      "disconnected",
    ] as const) {
      const a = row({ connection_status: status }).account;
      expect(needsFixing(a)).toBe(true);
      expect(whatToDo(a), status).toMatch(/\.$/);
    }
    expect(
      needsFixing(
        row({ connection_status: "disconnected", archived_at: "2026-12-01" })
          .account,
      ),
    ).toBe(false);
  });
});
