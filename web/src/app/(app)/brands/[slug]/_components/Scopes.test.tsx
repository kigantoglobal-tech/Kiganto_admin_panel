import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { APP_ROLES } from "@/lib/enums";
import type { DeliverablesLoad } from "./DeliverablesData";
import {
  canTakeBack,
  type DeliverableRow,
  endsScopes,
  type LoadedScope,
  noPlanText,
  periodText,
} from "./DeliverablesModel";
import { ScopeForm } from "./ScopeForms";

/** What a client from before the panel has signed, loaded from a file (P5 loose ends C). */

const mocks = vi.hoisted(() => ({
  requireMe: vi.fn(),
  load: vi.fn(),
  rpc: vi.fn(),
  from: vi.fn(),
}));
vi.mock("@/lib/auth/require-me", () => ({ requireMe: mocks.requireMe }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ rpc: mocks.rpc, from: mocks.from }),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("./DeliverablesData", () => ({ loadDeliverables: mocks.load }));
import { DeliverablesSection } from "./Deliverables";
import { DealScopes } from "./Scopes";

const SOW = "d0000000-0000-4000-8000-000000000001";
const V1 = "2026-12-20T06:00:00+00:00";
const V2 = "2026-12-21T06:00:00+00:00";
const scope: LoadedScope = {
  id: SOW,
  status: "signed",
  start_on: "2024-04-01",
  end_on: null,
  signed_on: "2024-03-20",
  imported_on: "2026-12-20",
  version: V1,
  contract: "KG-1",
};
const load: DeliverablesLoad = {
  state: "ok",
  today: "2026-12-27",
  month: "2026-12-01",
  current: [],
  earlier: [],
  sows: [scope],
  loaded: [scope],
  alerts: new Map(),
};
const BRAND = {
  id: "b1",
  slug: "demo-foods",
  name: "Demo Foods",
  kind: "client",
  status: "active" as const,
};
const form = (version = V1, end_on: string | null = null, back = true) => (
  <ScopeForm
    current={{ id: SOW, end_on, version }}
    name="contract KG-1"
    canTakeBack={back}
  />
);
const save = () =>
  fireEvent.click(screen.getByRole("button", { name: "Save" }));

beforeEach(() => {
  vi.clearAllMocks();
  mocks.requireMe.mockResolvedValue({ role: "account_manager" });
  mocks.load.mockResolvedValue(load);
});
afterEach(cleanup);

describe("This month of a client from before the panel", () => {
  it("says where the plan comes from and since when it counts", async () => {
    render(await DeliverablesSection({ brand: BRAND }));
    expect(
      screen.getByText(
        /What contract KG-1 covers was signed on .*20 Mar 2024 and loaded from a file on .*20 Dec(?: 2026)?\. It counts from that day/,
      ),
    ).toBeVisible();
    expect(
      periodText(
        { month: "2026-12-01", from_day: "2026-12-20" } as DeliverableRow,
        "2026-12-27",
        "2026-12-20",
      ),
    ).toMatch(/^Counted since .*when this SOW was loaded from a file\.$/);
  });

  it("only who approves a SOW gets the form", async () => {
    expect(APP_ROLES.filter(endsScopes)).toEqual(["founder", "business_head"]);
    for (const role of ["sales_head", "founder", "business_head"]) {
      mocks.requireMe.mockResolvedValue({ role });
      const { container } = render(await DeliverablesSection({ brand: BRAND }));
      expect(container.querySelectorAll("form")).toHaveLength(
        role === "sales_head" ? 0 : 1,
      );
      cleanup();
    }
  });

  it("a scope without lines says which file is missing, not that the night adds them", async () => {
    render(await DeliverablesSection({ brand: BRAND }));
    expect(screen.getByText("Its lines are not loaded yet")).toBeVisible();
    expect(screen.queryByText(/added overnight/)).toBeNull();
  });

  it("without any SOW it names the way in for such a client", () => {
    expect(
      noPlanText({ kind: "client", status: "active" }, [], "2026-12-27").text,
    ).toMatch(/from before the panel, the Business Head or the Founder loads/);
  });

  it("can be taken back for 30 days, the day of the load included", () => {
    expect(canTakeBack("2026-12-01", "2026-12-30")).toBe(true);
    expect(canTakeBack("2026-12-01", "2026-12-31")).toBe(false);
  });
});

describe("beside the SOW of a deal", () => {
  const rows = (data: unknown, error: unknown = null) => {
    const chain: Record<string, unknown> = {
      then: (done: (r: unknown) => unknown) => done({ data, error }),
    };
    for (const name of ["select", "eq", "not", "limit"])
      chain[name] = () => chain;
    mocks.from.mockReturnValue(chain);
  };
  const row = {
    id: SOW,
    status: "signed",
    start_on: "2024-04-01",
    end_on: null,
    signed_on: "2024-03-20",
    imported_on: "2026-12-20",
    updated_at: V1,
    contract: { number: "KG-1" },
  };

  it("the client's page says that both are planned, until the older one has a last day", async () => {
    const deal = { ...scope, imported_on: null, opportunity_id: "o1" };
    mocks.load.mockResolvedValue({ ...load, sows: [scope, deal] });
    const { container } = render(await DeliverablesSection({ brand: BRAND }));
    expect(container.querySelector("[data-both]")).toHaveTextContent(
      /both are planned.* The Business Head or the Founder does that\.$/,
    );
    cleanup();
    mocks.load.mockResolvedValue({
      ...load,
      loaded: [{ ...scope, end_on: "2027-01-31" }],
      sows: [scope, deal],
    });
    const later = render(await DeliverablesSection({ brand: BRAND }));
    expect(later.container.querySelector("[data-both]")).toBeNull();
  });

  it("the deal's page has the same, with the form to end it, and nothing when no scope was loaded", async () => {
    mocks.requireMe.mockResolvedValue({ role: "business_head" });
    rows([row]);
    render(await DealScopes({ brandId: "b1" }));
    expect(
      screen.getByRole("heading", {
        name: "An older scope of this client still runs",
      }),
    ).toBeVisible();
    expect(
      screen.getByRole("form", { name: "End what contract KG-1 covers" }),
    ).toBeInTheDocument();
    cleanup();
    rows([]);
    expect(await DealScopes({ brandId: "b1" })).toBeNull();
    rows(null, { message: "x" });
    render(await DealScopes({ brandId: "b1" }));
    expect(screen.getByText(/could not be loaded/)).toBeVisible();
  });
});

describe("ending it", () => {
  it("asks for a day or the tick, never both, before anything is sent", async () => {
    render(form());
    save();
    expect(await screen.findByText("Choose the last day.")).toBeVisible();
    fireEvent.change(screen.getByLabelText("Last day"), {
      target: { value: "2027-01-31" },
    });
    fireEvent.click(screen.getByRole("checkbox"));
    save();
    expect(
      await screen.findByText(/Leave the day empty to take/),
    ).toBeVisible();
    expect(screen.getByLabelText("Last day")).toHaveValue("2027-01-31");
    expect(screen.getByRole("checkbox")).toBeChecked();
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("sends the last day over the version it was filled with, and the next save goes over the new one", async () => {
    mocks.rpc.mockResolvedValue({ data: V2, error: null });
    const { rerender } = render(form());
    fireEvent.change(screen.getByLabelText("Last day"), {
      target: { value: "2027-01-31" },
    });
    save();
    await waitFor(() =>
      expect(mocks.rpc).toHaveBeenCalledWith("end_loaded_sow", {
        p_id: SOW,
        p_move: "end",
        p_last_day: "2027-01-31",
        p_seen: V1,
      }),
    );
    rerender(form(V2, "2027-01-31"));
    fireEvent.change(screen.getByLabelText("Last day"), {
      target: { value: "2027-02-28" },
    });
    save();
    await waitFor(() => expect(mocks.rpc).toHaveBeenCalledTimes(2));
    expect(mocks.rpc.mock.calls[1]![1]).toMatchObject({ p_seen: V2 });
  });

  it("takes a last day off again when the field is emptied", async () => {
    mocks.rpc.mockResolvedValue({ data: V2, error: null });
    render(form(V1, "2027-01-31"));
    fireEvent.change(screen.getByLabelText("Last day"), {
      target: { value: "" },
    });
    save();
    await waitFor(() =>
      expect(mocks.rpc).toHaveBeenCalledWith("end_loaded_sow", {
        p_id: SOW,
        p_move: "keep",
        p_last_day: null,
        p_seen: V1,
      }),
    );
  });

  it("says before it is taken back what goes, and that delivered work forbids it", () => {
    render(form());
    expect(
      screen.getByText(/Only while nothing was delivered on it\. Its lines/),
    ).toBeVisible();
  });

  it("an open form keeps its version when somebody else changes the scope", async () => {
    mocks.rpc.mockResolvedValue({
      data: null,
      error: {
        code: "P0001",
        details: "stale",
        message:
          "Someone changed this scope after you opened it. Load the new values and look again.",
      },
    });
    const { rerender } = render(form());
    fireEvent.click(screen.getByRole("checkbox"));
    rerender(form(V2, "2027-03-31"));
    save();
    await waitFor(() => expect(mocks.rpc).toHaveBeenCalled());
    expect(mocks.rpc.mock.calls[0]![1]).toEqual({
      p_id: SOW,
      p_move: "back",
      p_last_day: null,
      p_seen: V1,
    });
    expect(await screen.findByText(/Someone changed this scope/)).toBeVisible();
  });

  it("after 30 days there is no tick, and a technical error is never shown", async () => {
    mocks.rpc.mockResolvedValue({
      data: null,
      error: { code: "42501", message: "permission denied for table sows" },
    });
    render(form(V1, "2027-01-31", false));
    expect(screen.queryByRole("checkbox")).toBeNull();
    save();
    expect(
      await screen.findByText(
        "This could not be saved. Try again in a moment.",
      ),
    ).toBeVisible();
  });
});
