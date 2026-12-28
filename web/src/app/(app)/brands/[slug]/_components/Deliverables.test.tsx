import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DeliverablesLoad } from "./DeliverablesData";
import type { DeliverableRow } from "./DeliverablesModel";

const mocks = vi.hoisted(() => ({ requireMe: vi.fn(), load: vi.fn() }));
vi.mock("@/lib/auth/require-me", () => ({ requireMe: mocks.requireMe }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
}));
vi.mock("./DeliverablesData", () => ({ loadDeliverables: mocks.load }));
vi.mock("./DeliverablesForms", () => ({
  CorrectionForm: ({ name }: { name: string }) => <form aria-label={name} />,
}));
vi.mock("./IssuesForms", () => ({
  IssueFocus: ({ elementId }: { elementId: string }) => (
    <i data-testid="focus">{elementId}</i>
  ),
}));
vi.mock("../../_components/BrandForms", () => ({
  Disclosure: ({ children }: { children: React.ReactNode }) => children,
}));
vi.mock("@/components/threads/ThreadBadge", () => ({
  ThreadBadge: ({ label, goTo }: { label: string; goTo: string }) => (
    <button type="button" aria-label={`Remarks on ${label}`} data-to={goTo} />
  ),
}));

import { DeliverablesSection } from "./Deliverables";

const BRAND = {
  id: "b1",
  slug: "demo-foods",
  name: "Demo Foods",
  kind: "client",
  status: "active" as const,
};
const line = (part: Partial<DeliverableRow>): DeliverableRow => ({
  id: "m1",
  sow_item_id: "l1",
  month: "2026-12-01",
  service: "Social media management",
  deliverable: "Reels",
  unit: null,
  department: "Social media",
  from_day: "2026-01-01",
  to_day: null,
  in_force: true,
  planned_qty: 12,
  delivered_qty: 5,
  correction_qty: null,
  correction_note: null,
  corrected_by_name: null,
  corrected_at: null,
  note: null,
  expected_qty: 9,
  behind: false,
  can_correct: false,
  was_paused: false,
  undated: 0,
  ...part,
});
const ok = (
  part: Partial<Extract<DeliverablesLoad, { state: "ok" }>>,
): DeliverablesLoad => ({
  state: "ok",
  today: "2026-12-20",
  month: "2026-12-01",
  current: [],
  earlier: [],
  sows: [],
  loaded: [],
  alerts: new Map(),
  ...part,
});
async function open(load: DeliverablesLoad, lineParam?: string) {
  mocks.load.mockResolvedValue(load);
  return render(await DeliverablesSection({ brand: BRAND, lineParam }));
}

beforeEach(() => mocks.requireMe.mockReset().mockResolvedValue({}));
afterEach(cleanup);

describe("This month", () => {
  it("shows planned, counted and the correction apart, and what is behind", async () => {
    await open(
      ok({
        current: [
          line({
            behind: true,
            correction_qty: 1,
            correction_note: "Sent by hand",
            corrected_by_name: "Asha R.",
            corrected_at: "2026-12-18T06:00:00Z",
            note: "Client was late",
            can_correct: true,
          }),
        ],
      }),
    );
    expect(mocks.requireMe).toHaveBeenCalled();
    const item = screen.getByRole("listitem");
    expect(item).toHaveTextContent("6 of 12 delivered");
    expect(item).toHaveTextContent("Counted from linked work:5");
    expect(item).toHaveTextContent(/Correction:\+1, by Asha R\. on/);
    expect(item).toHaveTextContent("Reason for the correction: Sent by hand");
    expect(item).toHaveTextContent("Why it is behind: Client was late");
    expect(item).toHaveTextContent("Due by now:about 9");
    expect(within(item).getByText("Behind")).toBeInTheDocument();
    expect(
      screen.getByRole("form", { name: "Reels, December 2026" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", {
        name: "Remarks on Demo Foods · SOW line: Reels",
      }),
    ).toHaveAttribute("data-to", "/brands/demo-foods?line=l1");
  });

  it("offers no correction to someone who may not make one", async () => {
    await open(ok({ current: [line({})] }));
    expect(screen.queryByRole("form")).not.toBeInTheDocument();
  });

  it("says that there is no signed SOW", async () => {
    await open(ok({}));
    expect(screen.getByText("No signed SOW yet")).toBeInTheDocument();
    expect(screen.queryByText(/delivered$/)).not.toBeInTheDocument();
  });

  it("lists the months before; a line has its badge once, on its newest month", async () => {
    await open(
      ok({
        current: [line({})],
        earlier: [
          {
            month: "2026-11-01",
            rows: [
              line({ id: "m2", month: "2026-11-01", expected_qty: 12 }),
              line({
                id: "m3",
                sow_item_id: "l9",
                month: "2026-11-01",
                deliverable: "Statics",
                delivered_qty: 12,
              }),
            ],
          },
        ],
      }),
      "l9",
    );
    expect(screen.getByText("November 2026")).toHaveTextContent(
      "2 lines, 1 short",
    );
    expect(
      screen.getAllByRole("button", { name: /SOW line: Reels/ }),
    ).toHaveLength(1);
    expect(screen.getByTestId("focus")).toHaveTextContent("line-l9");
    // The month and the line of the link are open, the others are not.
    expect(
      [...document.querySelectorAll("details[open] > summary")].map(
        (summary) => summary.textContent,
      ),
    ).toEqual([
      expect.stringMatching(/^November 2026/),
      expect.stringMatching(/^Statics/),
    ]);
  });

  it("says what is not counted and which days are not due", async () => {
    await open(ok({ current: [line({ undated: 2, was_paused: true })] }));
    expect(screen.getByRole("listitem")).toHaveTextContent(
      /2 finished pieces of work on this line have no date.*paused for part of this month/,
    );
  });

  it("puts each line one level under its heading", async () => {
    await open(
      ok({
        current: [line({})],
        earlier: [
          {
            month: "2026-11-01",
            rows: [line({ id: "m2", month: "2026-11-01" })],
          },
        ],
      }),
      "l1",
    );
    const levels = [...document.querySelectorAll("h2, h3, h4")].map(
      (h) => `${h.tagName} ${h.textContent}`,
    );
    expect(levels).toEqual([
      "H2 This month",
      "H3 Reels",
      "H3 Earlier months",
      "H4 Reels",
    ]);
  });

  it("says when the line in a link is not here", async () => {
    await open(ok({ current: [line({})] }), "nope");
    expect(screen.getByRole("status")).toHaveTextContent(
      "SOW line in the link",
    );
  });

  it("tells no access and an error apart from nothing planned", async () => {
    await open({ state: "no_access" });
    expect(
      screen.getByText("You do not have access to the deliverables"),
    ).toBeInTheDocument();
    cleanup();
    await open({ state: "error" });
    expect(screen.getByText(/could not be loaded/)).toBeInTheDocument();
  });
});
