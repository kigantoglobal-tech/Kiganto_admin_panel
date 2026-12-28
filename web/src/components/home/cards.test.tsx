import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { formatRupees } from "@/lib/format";
import { BrandCard, adsWords } from "./BrandCard";
import { pitchText } from "./CrossSell";
import type { BrandCardRow } from "./data";
import { feeColumns, feeNotes } from "./RevenueChart";
import { brand, FEES } from "./testing";

vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({}) }));
vi.mock("@/lib/auth/require-me", () => ({ requireMe: async () => ({}) }));
vi.mock("@/components/threads/ThreadBadge", () => ({
  ThreadBadge: (p: { recordType: string; recordId: string | null }) => (
    <button type="button" data-badge={`${p.recordType}:${p.recordId}`} />
  ),
}));
afterEach(cleanup);

describe("a brand card", () => {
  const ads = (more: Partial<NonNullable<BrandCardRow["ads"]>>) => ({
    ...brand().ads!,
    ...more,
  });

  it("has health, branches in words, ads, posts and a button to each account, and no fee", () => {
    const { container } = render(<BrandCard brand={brand()} />);
    expect(
      screen.getByRole("link", { name: "Bloom Skincare" }),
    ).toHaveAttribute("href", "/brands/bloom-skincare");
    expect(screen.getByText("Amber")).toBeInTheDocument();
    expect(
      screen.getByText("Works with Kiganto Agency, Kiganto Studio."),
    ).toBeInTheDocument();
    expect(container).toHaveTextContent(
      "Ads today: ₹71,000 of ₹90,000 daily cap · ROAS last 7 days: Meta 3.23×, Google 2.40×",
    );
    expect(container).toHaveTextContent(
      "Content this month: 15 of 24 published",
    );
    expect(
      screen
        .getByRole("list", { name: "Links of Bloom Skincare" })
        .querySelectorAll('a[target="_blank"]'),
    ).toHaveLength(3);
    expect(container).not.toHaveTextContent(/a month|fee/i);
  });

  it("says what is not known, and has no line for what is not the person's", () => {
    const { container, rerender } = render(
      <BrandCard
        brand={brand({
          health: null,
          account_manager: null,
          ads: ads({ spend_today: null, not_read: 2 }),
        })}
      />,
    );
    expect(container).toHaveTextContent("Not reviewed");
    expect(container).toHaveTextContent("No Account Manager");
    expect(container).toHaveTextContent(
      "Ads today: not read in the last 3 hours",
    );
    expect(container).not.toHaveTextContent("₹0");
    rerender(<BrandCard brand={brand({ ads: null, content: null })} />);
    expect(container).not.toHaveTextContent(/Ads today|Content this month/);
  });

  it("says which accounts are not in a sum", () => {
    expect(adsWords(ads({ not_read: 1, cap: null, no_cap: 1 })).rest).toBe(
      "no cap on 1 account · 1 account not read · ROAS last 7 days: Meta 3.23×, Google 2.40×",
    );
    expect(
      adsWords(
        ads({
          sales: null,
          leads: [
            {
              platform: "meta",
              accounts: 3,
              counted: 2,
              spend: 1,
              leads: 1,
              cost: 15_000,
            },
          ],
        }),
      ).rest,
    ).toBe(
      "of ₹90,000 daily cap · cost per lead last 7 days: Meta ₹150 (2 of 3 accounts)",
    );
  });

  it("says why one platform has no ratio beside the other's, and leaves another currency out", () => {
    const part = { accounts: 1, spend: null, revenue: null, roas: null };
    const sold = brand({}).ads!.sales!;
    expect(
      adsWords(
        ads({
          other_currency: 1,
          sales: [sold[0], { ...part, platform: "google", counted: 0 }],
        }),
      ).rest,
    ).toBe(
      "of ₹90,000 daily cap · 1 account in another currency · ROAS last 7 days: Meta 3.23×, Google not read",
    );
    // Nothing known of either: no ratio at all.
    expect(
      adsWords(ads({ sales: [{ ...part, platform: "meta", counted: 0 }] }))
        .rest,
    ).toBe("of ₹90,000 daily cap");
    const { container } = render(
      <BrandCard
        brand={{
          ...brand({}),
          ads: ads({
            accounts: 0,
            other_currency: 1,
            spend_today: null,
            cap: null,
            sales: null,
          }),
        }}
      />,
    );
    expect(container).toHaveTextContent("Ads today: not in rupees");
  });
});

describe("the monthly fees", () => {
  const row = FEES[0];

  it("have a column for each month: nothing ran is 0, a fee without an amount is not known, before the first contract there is none", () => {
    const [before, first] = feeColumns([
      { ...row, month: "2026-11-01", known: false, amount: null, fees: 0 },
      { ...row, month: "2026-12-01", amount: 5_00, fees: 1 },
      {
        ...row,
        month: "2026-12-01",
        unit_code: "studio",
        amount: null,
        fees: 0,
      },
      { ...row, month: "2026-12-01", unit_code: "tech", amount: null, fees: 2 },
    ]);
    expect(before).toMatchObject({ short: "Nov", now: false, parts: null });
    expect(first).toMatchObject({
      label: "December 2026",
      now: true,
      parts: { agency: 5_00, studio: 0, ai_studio: null, tech: null },
    });
  });

  it("say what they are, and what is not in the columns", () => {
    expect(feeNotes(FEES)).toHaveLength(1);
    const notes = feeNotes([
      ...FEES,
      {
        ...row,
        month: "2026-12-01",
        unit_code: "other",
        amount: 300_000_00,
        missing: 1,
      },
      { ...row, before_panel: true },
    ]).join(" ");
    expect(notes).toContain("These are not invoices.");
    expect(notes).toContain("1 fee of this month without an amount.");
    expect(notes).toContain(
      `${formatRupees(300_000_00)} a month is not split by branch`,
    );
    expect(notes).toContain("may lack contracts");
  });
});

it("a pitch is said in words, and a rule without words is left out", () => {
  expect(pitchText(["studio:ad_creatives", "tech:something_new"])).toBe(
    "Studio: ad creatives to replace tired ads",
  );
});
