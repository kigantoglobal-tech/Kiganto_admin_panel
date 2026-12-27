import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { meFor } from "@/components/layout/testing";

/**
 * Empty and "could not be loaded" states of the sections that read other
 * tasks' data (P1-T19 round 2, L-2 and I-1): blockers, handoffs and decisions
 * (P1-T16's loaders), the update board (P1-T15's RPC), team work and the KPI
 * tiles. A failed read says so and shows no number; an empty one says what
 * would show (G-10).
 */

const requireMe = vi.fn();
const loaders = {
  loadBlockers: vi.fn(),
  loadHandoffs: vi.fn(),
  loadDecisions: vi.fn(),
  loadSection: vi.fn(),
  loadTeamTasks: vi.fn(),
  loadScorecard: vi.fn(),
};

vi.mock("@/lib/auth/require-me", () => ({ requireMe: () => requireMe() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({}) }));
vi.mock("@/app/(app)/tasks/_shared/alert-badges", () => ({
  loadAlertBadges: async () => new Map(),
}));
vi.mock("@/app/(app)/decisions/_lib/registers", async (importOriginal) => ({
  ...(await importOriginal<
    typeof import("@/app/(app)/decisions/_lib/registers")
  >()),
  loadRecordAlerts: async () => new Map(),
}));
vi.mock(
  "@/app/(app)/tasks/_components/BlockerData",
  async (importOriginal) => ({
    ...(await importOriginal<
      typeof import("@/app/(app)/tasks/_components/BlockerData")
    >()),
    loadBlockers: () => loaders.loadBlockers(),
  }),
);
vi.mock(
  "@/app/(app)/tasks/_components/HandoffData",
  async (importOriginal) => ({
    ...(await importOriginal<
      typeof import("@/app/(app)/tasks/_components/HandoffData")
    >()),
    loadHandoffs: () => loaders.loadHandoffs(),
  }),
);
vi.mock("@/app/(app)/decisions/_lib/data", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/app/(app)/decisions/_lib/data")>()),
  loadDecisions: () => loaders.loadDecisions(),
  loadDecisionRemarkKeys: async () => new Map(),
}));
vi.mock("@/app/(app)/kpis/_components/scorecard-data", () => ({
  loadScorecard: () => loaders.loadScorecard(),
}));
vi.mock("./data", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./data")>()),
  loadSection: (...args: unknown[]) => loaders.loadSection(...args),
  loadTeamTasks: () => loaders.loadTeamTasks(),
}));

const {
  BlockersSection,
  DecisionsSection,
  HandoffsSection,
  HomeKpis,
  TeamUpdatesSection,
  TeamWorkSection,
} = await import("./sections");

const now = new Date("2026-12-24T06:30:00Z");
const ctx = { me: meFor("team_lead"), now, today: "2026-12-24" };

beforeEach(() => {
  requireMe.mockReset();
  requireMe.mockResolvedValue(ctx.me);
  for (const fn of Object.values(loaders)) fn.mockReset();
});
afterEach(cleanup);

function count(key: string) {
  return document.querySelector(`[data-count="${key}"]`);
}
function notLoaded(what: string) {
  return screen.getByText(
    `${what} could not be loaded. Try again in a moment.`,
  );
}

describe("Blockers", () => {
  it.each(["mine", "all"] as const)(
    "%s: says the blockers could not be loaded, with no count",
    async (scope) => {
      loaders.loadBlockers.mockResolvedValue(null);
      render(await BlockersSection({ ctx, scope }));
      expect(notLoaded("Blockers")).toBeInTheDocument();
      expect(count(`blockers-${scope}-open`)).toBeNull();
      expect(screen.queryByRole("link", { name: "All blockers" })).toBeNull();
    },
  );

  it("has an empty state with a real 0", async () => {
    loaders.loadBlockers.mockResolvedValue([]);
    render(await BlockersSection({ ctx, scope: "mine" }));
    expect(screen.getByText(/^No open blockers\./)).toBeInTheDocument();
    expect(count("blockers-mine-open")).toHaveAttribute("data-value", "0");
    expect(screen.getByRole("link", { name: "0 Open" })).toHaveAttribute(
      "href",
      "/blockers?mine=1",
    );
  });
});

describe("Handoffs", () => {
  it("says the handoffs could not be loaded, with no count", async () => {
    loaders.loadHandoffs.mockResolvedValue(null);
    render(await HandoffsSection({ ctx }));
    expect(notLoaded("Handoffs")).toBeInTheDocument();
    expect(count("handoffs-requested")).toBeNull();
    expect(count("handoffs-overdue")).toBeNull();
  });

  it("has an empty state", async () => {
    loaders.loadHandoffs.mockResolvedValue([]);
    render(await HandoffsSection({ ctx }));
    expect(screen.getByText(/^No handoffs waiting\./)).toBeInTheDocument();
    expect(count("handoffs-requested")).toHaveAttribute("data-value", "0");
    expect(count("handoffs-overdue")).toHaveAttribute("data-value", "0");
  });
});

describe("Decisions", () => {
  it.each(["decider", "owner"] as const)(
    "%s: says the decisions could not be loaded, with no count",
    async (who) => {
      loaders.loadDecisions.mockResolvedValue(null);
      render(await DecisionsSection({ ctx, who }));
      expect(notLoaded("Decisions")).toBeInTheDocument();
      expect(count(`decisions-${who}-open`)).toBeNull();
    },
  );

  it.each([
    ["decider", "Nothing is waiting for your decision."],
    ["owner", "None of the decisions you raised is waiting."],
  ] as const)("%s: has an empty state", async (who, text) => {
    loaders.loadDecisions.mockResolvedValue([]);
    render(await DecisionsSection({ ctx, who }));
    expect(screen.getByText(text)).toBeInTheDocument();
    expect(count(`decisions-${who}-open`)).toHaveAttribute("data-value", "0");
    expect(count(`decisions-${who}-overdue`)).toHaveAttribute(
      "data-value",
      "0",
    );
  });
});

describe("Team updates", () => {
  it.each([false, true])(
    "statusOnly %s: says the board could not be loaded, with no count",
    async (statusOnly) => {
      loaders.loadSection.mockResolvedValue(null);
      render(await TeamUpdatesSection({ ctx, statusOnly }));
      expect(notLoaded("The update board")).toBeInTheDocument();
      expect(count("board-missing")).toBeNull();
    },
  );

  const numbers = (n: number, keys: Record<string, number> = {}) => ({
    n,
    amount: null,
    missing: 0,
    oldest: null,
    keys: Object.fromEntries(
      Object.entries(keys).map(([key, v]) => [
        key,
        { n: v, amount: null, missing: 0, oldest: null },
      ]),
    ),
  });

  it("says nobody must submit when the board is empty, not 0 missing", async () => {
    loaders.loadSection.mockResolvedValue({
      tiles: { board: numbers(0), "board-missing-7d": numbers(0) },
    });
    render(await TeamUpdatesSection({ ctx }));
    expect(
      screen.getByText(
        /^Nobody in your line must submit a daily update today\./,
      ),
    ).toBeInTheDocument();
    expect(count("board-missing")).toBeNull();
  });

  it("takes its numbers from the database's count, however many people there are (Q-11)", async () => {
    loaders.loadSection.mockResolvedValue({
      tiles: {
        board: numbers(1500, { submitted: 1300, missing: 200 }),
        "board-missing-7d": numbers(2100),
      },
    });
    render(await TeamUpdatesSection({ ctx }));
    expect(loaders.loadSection).toHaveBeenCalledWith([
      "board",
      "board-missing-7d",
    ]);
    expect(count("board-submitted")).toHaveAttribute("data-value", "1300");
    expect(count("board-late")).toHaveAttribute("data-value", "0");
    expect(count("board-missing-7d")).toHaveAttribute("data-value", "2100");
    expect(count("board-missing")).toHaveAttribute(
      "href",
      "/home/board?key=missing",
    );
    expect(
      screen.getByText(/^1500 people must submit today\./),
    ).toBeInTheDocument();
  });

  it("is left out for a role that has no board", async () => {
    loaders.loadSection.mockResolvedValue({ tiles: {} });
    render(<>{await TeamUpdatesSection({ ctx })}</>);
    expect(document.querySelector("[data-home-section]")).toBeNull();
  });
});

describe("Team work", () => {
  it("says the team tasks could not be loaded, with no count", async () => {
    loaders.loadTeamTasks.mockResolvedValue(null);
    render(await TeamWorkSection({ ctx }));
    expect(notLoaded("Team tasks")).toBeInTheDocument();
    expect(count("team-overdue")).toBeNull();
    expect(count("team-review")).toBeNull();
  });

  it("has an empty state for both lists", async () => {
    loaders.loadTeamTasks.mockResolvedValue({
      overdue: { count: 0, rows: [] },
      review: { count: 0, rows: [] },
    });
    render(await TeamWorkSection({ ctx }));
    expect(screen.getByText("Nothing overdue.")).toBeInTheDocument();
    expect(
      screen.getByText("Nothing is waiting for review."),
    ).toBeInTheDocument();
    expect(count("team-overdue")).toHaveAttribute("data-value", "0");
    expect(count("team-review")).toHaveAttribute("data-value", "0");
  });
});

describe("Your KPIs (I-1)", () => {
  it("says the KPIs could not be loaded instead of vanishing (G-10)", async () => {
    loaders.loadScorecard.mockResolvedValue(null);
    render(await HomeKpis({ ctx }));
    expect(
      screen.getByRole("heading", { level: 2, name: "Your KPIs" }),
    ).toBeInTheDocument();
    expect(notLoaded("Your KPIs")).toBeInTheDocument();
  });

  it("says when the role has no KPIs yet", async () => {
    loaders.loadScorecard.mockResolvedValue({
      person: { id: ctx.me.person.id, name: "Asha Test", role: "team_lead" },
      tiles: [],
    });
    render(await HomeKpis({ ctx }));
    expect(
      screen.getByText(/^No KPIs are defined for your role yet\./),
    ).toBeInTheDocument();
  });
});
