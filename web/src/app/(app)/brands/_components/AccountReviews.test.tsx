import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { BrandRecord } from "../_lib/brand-data";
import type { AccountReview } from "../_lib/reviews";
import { AccountReviews } from "./AccountReviews";

const loadReviews = vi.hoisted(() => vi.fn());
vi.mock("../_lib/reviews", () => ({ loadReviews }));
vi.mock("../review-actions", () => ({
  saveReview: vi.fn(),
  cancelReview: vi.fn(),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
}));
afterEach(cleanup);

const BRAND = {
  id: "b1",
  slug: "demo-foods",
  name: "Demo Foods",
  next_review_on: "2027-04-05",
  review_cadence_months: 6,
} as BrandRecord;
const review = (extra: Partial<AccountReview>): AccountReview => ({
  id: "r1",
  status: "completed",
  scheduled_at: "2027-01-05T05:00:00Z",
  held_at: "2027-01-05T05:00:00Z",
  summary: "Spend goes up",
  next_action: null,
  owner: "Harish T.",
  meeting_id: null,
  meeting: null,
  updated_at: "v1",
  ...extra,
});
async function show(rows: AccountReview[] | null, mayEdit = true) {
  loadReviews.mockResolvedValue(rows && { rows, cut: false, calendar: null });
  render(await AccountReviews({ brand: BRAND, mayEdit }));
}

describe("Account reviews on the brand page", () => {
  it("can be recorded on a client without a deal", async () => {
    await show([]);
    expect(screen.getByText(/One is due every 6 months/)).toBeInTheDocument();
    expect(
      screen.getByText("No account review recorded yet."),
    ).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: "Record an account review" }),
    );
    for (const label of ["Held at (IST) (required)", "Summary", "Next step"])
      expect(screen.getByLabelText(label)).toBeInTheDocument();
  });
  it("tells a planned one from a held one", async () => {
    await show([
      review({
        id: "r2",
        status: "scheduled",
        scheduled_at: "2099-01-05T05:00:00Z",
        held_at: null,
        summary: null,
        meeting_id: "m1",
        meeting: {
          id: "m1",
          title: "Account review: Demo Foods",
          status: "scheduled",
          meet_url: null,
          gcal_synced_at: null,
          gcal_error: null,
        },
      }),
      review({}),
    ]);
    expect(
      screen.getByRole("link", { name: /^Open in the calendar/ }),
    ).toHaveAttribute("href", "/calendar/m1");
    expect(screen.getByText("Spend goes up")).toBeInTheDocument();
    expect(screen.queryByText("No summary yet")).toBeNull();
    expect(
      screen.getByRole("button", { name: /^Cancel this review/ }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /^Take this review back/ }),
    ).toBeInTheDocument();
  });
  it("is only read by those who do not write the brand, and says when it could not be loaded", async () => {
    await show([review({})], false);
    expect(screen.queryByRole("button")).toBeNull();
    cleanup();
    await show(null, false);
    expect(screen.getByText(/could not be loaded/)).toBeInTheDocument();
  });
});
