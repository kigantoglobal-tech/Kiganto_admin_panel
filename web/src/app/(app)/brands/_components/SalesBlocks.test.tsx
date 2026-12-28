import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AccessRequestRow } from "@/components/access/AccessRequestList";
import { brand } from "@/components/home/testing";
import type { AppRole } from "@/lib/enums";
import {
  type BrandFacts,
  type CatalogueService,
  matrixAccess,
  type Pitch,
} from "../_lib/list-model";
import { AccessBlocks } from "./AccessBlocks";
import { Catalogue } from "./Catalogue";
import { CrossSellMatrix } from "./CrossSellMatrix";
import { PitchLog } from "./Pitches";
import { RulesCard } from "./RulesCard";

const actions = vi.hoisted(() => ({
  pitchNow: vi.fn(),
  setPitchOutcome: vi.fn(),
  logPitch: vi.fn(),
  saveSetting: vi.fn(),
  requestAccess: vi.fn(),
  refresh: vi.fn(),
}));
vi.mock("../pitch-actions", () => actions);
vi.mock("../../admin/settings/actions", () => actions);
vi.mock("../actions", () => ({}));
vi.mock("../../billing/actions", () => ({}));
vi.mock("@/components/access/actions", () => ({
  ...actions,
  decideRequest: vi.fn(),
  revokeGrant: vi.fn(),
  withdrawRequest: vi.fn(),
}));
vi.mock("next/navigation", async (original) => ({
  ...(await original<object>()),
  useRouter: () => ({ refresh: actions.refresh }),
}));

afterEach(cleanup);
beforeEach(() => {
  vi.clearAllMocks();
  actions.pitchNow.mockResolvedValue({ ok: true });
  actions.setPitchOutcome.mockResolvedValue({ ok: true });
});

const service = (
  id: string,
  department: string,
  unit: string,
): CatalogueService => ({
  id,
  code: id,
  name: id,
  active: true,
  department: { id: `d-${department}`, code: department },
  unit,
});
const SOCIAL = service("Social media management", "social_media", "agency");
const VIDEO = service("Video production", "studio", "studio");
const SEO = service("SEO and AI search", "seo", "agency");
const DEPARTMENTS = new Map([
  ["seo", "d-seo"],
  ["ai", "d-ai"],
]);
const FACTS = new Map<string, BrandFacts>([
  [
    "b1",
    {
      bought: [
        { service: SOCIAL, waits: null },
        { service: VIDEO, waits: "Paused" },
      ],
      fees: {
        monthly: 2_500_000,
        missing: 0,
        units: { agency: 2_500_000 },
      },
    },
  ],
]);
const pitch = (more: Partial<Pitch> = {}): Pitch => ({
  id: "p1",
  brand_id: "b1",
  brand: { name: "Bloom Skincare", slug: "bloom-skincare" },
  department: "seo",
  service: null,
  pitched_by: "me",
  pitcher: "Harish T.",
  pitched_on: "2026-12-01",
  outcome: "waiting",
  answered_by: null,
  outcome_at: null,
  note: null,
  ...more,
});

function matrix(
  role: AppRole,
  more: Partial<Parameters<typeof CrossSellMatrix>[0]> = {},
) {
  return (
    <CrossSellMatrix
      access={matrixAccess(role)!}
      brands={[brand()]}
      facts={FACTS}
      pitches={[]}
      departments={DEPARTMENTS}
      minimum={3_500_000}
      {...more}
    />
  );
}
const cell = (department: string) =>
  document.querySelector<HTMLElement>(`[data-column="${department}"]`)!;

describe("the cross-sell matrix", () => {
  it("shows what is bought, why something waits, the fee and the rule", () => {
    render(matrix("founder"));
    expect(cell("social_media")).toHaveTextContent("On");
    expect(cell("studio")).toHaveTextContent("Video productionPaused");
    const row = screen.getByRole("row", { name: /Bloom Skincare/ });
    expect(row).toHaveTextContent("₹25,000");
    expect(row).toHaveTextContent("Agency ₹25,000 under ₹35,000");
  });

  it("logs a pitch with one press, says so in its place and keeps the focus there", async () => {
    const { rerender } = render(matrix("sales_head"));
    const button = screen.getByRole("button", {
      name: "Pitch: SEO to Bloom Skincare",
    });
    await act(async () => fireEvent.click(button));
    expect(actions.pitchNow).toHaveBeenCalledWith({
      brandId: "b1",
      departmentId: "d-seo",
    });
    expect(actions.refresh).toHaveBeenCalled();
    const word = within(cell("seo")).getByText("Waiting");
    expect(word).toHaveFocus();
    expect(within(cell("seo")).queryByRole("button")).toBeNull();
    // The page has the new pitch: the same place, and the focus stays.
    rerender(matrix("sales_head", { pitches: [pitch()] }));
    expect(word).toHaveFocus();
    // Taken back in the log: it can be pitched again.
    rerender(matrix("sales_head"));
    expect(within(cell("seo")).getByRole("button")).toBeInTheDocument();
  });

  it("shows a refusal beside the button", async () => {
    actions.pitchNow.mockResolvedValue({ ok: false, error: "Already pitched" });
    render(matrix("founder"));
    await act(async () =>
      fireEvent.click(within(cell("ai")).getByRole("button")),
    );
    expect(within(cell("ai")).getByRole("alert")).toHaveTextContent(
      "Already pitched",
    );
  });

  it("offers a declined one again, and not one that waits", () => {
    render(
      matrix("founder", {
        pitches: [
          pitch(),
          pitch({ id: "p2", department: "ai", outcome: "declined" }),
        ],
      }),
    );
    expect(within(cell("seo")).queryByRole("button")).toBeNull();
    expect(cell("seo")).toHaveTextContent("Waiting");
    expect(cell("ai")).toHaveTextContent("Declined");
    expect(within(cell("ai")).getByRole("button")).toHaveTextContent(
      "Pitch again",
    );
  });

  it("Finance reads it and logs nothing", () => {
    render(matrix("finance", { pitches: [pitch()] }));
    expect(screen.queryByRole("button")).toBeNull();
    expect(cell("seo")).toHaveTextContent("Waiting");
  });

  it("Sales Operations see the four branches, no fee, no rule and no pitch", () => {
    render(matrix("sales_ops", { facts: null, pitches: null }));
    expect(
      screen.getAllByRole("columnheader").map((head) => head.textContent),
    ).toEqual(["Brand", "Agency", "Studio", "AI", "Tech"]);
    expect(screen.getByRole("table")).not.toHaveTextContent(/₹|Pitch|Waiting/);
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("offers no pitch while the log could not be read, and no number while the contracts could not", () => {
    const { rerender } = render(matrix("founder", { pitches: null }));
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.getByRole("alert")).toHaveTextContent("could not be loaded");
    rerender(matrix("founder", { facts: null }));
    expect(screen.queryByRole("table")).toBeNull();
  });
});

describe("the pitch log", () => {
  const log = (role: AppRole, pitches: Pitch[] | null) => (
    <PitchLog
      me={{ role, personId: "me" }}
      access={matrixAccess(role)!}
      pitches={pitches}
      brands={[{ id: "b1", name: "Bloom Skincare" }]}
      services={[SEO, VIDEO]}
      today="2026-12-28"
    />
  );

  it("waiting ones first; who logged one sets its outcome, over the one shown", async () => {
    render(
      log("account_manager", [
        pitch({ id: "old", outcome: "declined", answered_by: "Asha T." }),
        pitch(),
        pitch({ id: "theirs", pitched_by: "other" }),
      ]),
    );
    const rows = document.querySelectorAll<HTMLElement>("[data-pitch-row]");
    expect([...rows].map((r) => r.dataset.pitchRow)).toEqual([
      "p1",
      "theirs",
      "old",
    ]);
    expect(within(rows[1]).queryByRole("button")).toBeNull();
    expect(rows[1]).toHaveTextContent("Waiting");
    await act(async () =>
      fireEvent.click(
        within(rows[0]).getByRole("button", {
          name: "Accepted: SEO to Bloom Skincare",
        }),
      ),
    );
    expect(actions.setPitchOutcome).toHaveBeenCalledWith({
      id: "p1",
      seen: "waiting",
      outcome: "accepted",
    });
    expect(screen.getByRole("status")).toHaveTextContent(
      "SEO to Bloom Skincare: accepted.",
    );
  });

  it("folds in what is more than ten", () => {
    render(
      log(
        "founder",
        Array.from({ length: 12 }, (_, i) => pitch({ id: `p${i}` })),
      ),
    );
    expect(screen.getByText("Show 2 more")).toBeInTheDocument();
  });

  it("the form offers teams that sell something, and is not Finance's", () => {
    const { rerender } = render(log("founder", []));
    expect(screen.getByText("No pitches logged yet.")).toBeInTheDocument();
    const what = screen.getByLabelText("What you offered");
    expect(
      [...what.querySelectorAll("optgroup")].map((group) => group.label),
    ).toEqual(["SEO", "Kiganto Studio"]);
    rerender(log("finance", []));
    expect(screen.queryByLabelText("What you offered")).toBeNull();
    rerender(log("finance", null));
    expect(screen.queryByText("No pitches logged yet.")).toBeNull();
  });
});

describe("the billing rules", () => {
  const VALUE = {
    min_monthly_per_category_paise: 3_500_000,
    min_per_deed_paise: 10_000_000,
  };

  it("the Founder saves both over the value the fields were filled from", async () => {
    actions.saveSetting.mockResolvedValue({
      saved: true,
      stored: { value: "{}" },
    });
    render(<RulesCard role="founder" value={VALUE} />);
    const monthly = screen.getByLabelText(/each branch, a month/);
    expect(monthly).toHaveValue("35000");
    fireEvent.change(monthly, { target: { value: "40,000" } });
    await act(async () =>
      fireEvent.click(screen.getByRole("button", { name: "Save rules" })),
    );
    expect(actions.saveSetting).toHaveBeenCalledWith({
      key: "billing_rules",
      value: { ...VALUE, min_monthly_per_category_paise: 4_000_000 },
      seen: VALUE,
      confirmed: false,
    });
    expect(actions.refresh).toHaveBeenCalled();
  });

  it("an amount that is none is not sent, and stays in the field", async () => {
    render(<RulesCard role="business_head" value={VALUE} />);
    const deed = screen.getByLabelText(/sales deed/);
    fireEvent.change(deed, { target: { value: "a lot" } });
    await act(async () =>
      fireEvent.click(screen.getByRole("button", { name: "Save rules" })),
    );
    expect(actions.saveSetting).not.toHaveBeenCalled();
    expect(screen.getByLabelText(/sales deed/)).toHaveValue("a lot");
    expect(screen.getByText(/Enter an amount/)).toBeInTheDocument();
  });

  it("the others read them", () => {
    render(<RulesCard role="sales_ops" value={VALUE} />);
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.getByRole("region")).toHaveTextContent("₹1,00,000");
  });
});

describe("the service catalogue", () => {
  const show = (more: Partial<Parameters<typeof Catalogue>[0]>) =>
    render(
      <Catalogue
        services={[SOCIAL, SEO]}
        counts={new Map([[SOCIAL.id, 2]])}
        everyBrand
        {...more}
      />,
    );

  it("says Not sold yet only to somebody who sees every brand", () => {
    show({});
    expect(screen.getByText("2 brands")).toBeInTheDocument();
    expect(screen.getByText("Not sold yet")).toBeInTheDocument();
    cleanup();
    show({ everyBrand: false });
    expect(screen.queryByText("Not sold yet")).toBeNull();
    expect(screen.getByText("None of your brands")).toBeInTheDocument();
  });

  it("counts that are hidden or not read are no zeros", () => {
    for (const counts of ["hidden", null] as const) {
      show({ counts });
      expect(screen.queryByText(/Not sold yet|\d brand/)).toBeNull();
      cleanup();
    }
  });
});

describe("access to brands", () => {
  const request = (more: Partial<AccessRequestRow>): AccessRequestRow => ({
    id: "r1",
    person_name: "Farhan T.",
    scope_type: "brand",
    scope_label: "Demo Foods",
    scope_path: null,
    reason: "Cover",
    status: "pending",
    shown_status: "pending",
    created_at: "2026-12-27T10:00:00Z",
    decider_name: null,
    decided_at: null,
    decision_note: null,
    grant_id: null,
    grant_ends_at: null,
    approver_name: null,
    mine: false,
    routed_to_me: true,
    on_behalf_of_name: null,
    can_decide: true,
    can_revoke: false,
    ...more,
  });

  it("shows what waits for me with the length of access, and nothing when nothing does", () => {
    const { rerender } = render(
      <AccessBlocks rows={[request({})]} asks={false} />,
    );
    expect(
      screen.getByRole("heading", { name: "Access requests waiting for you" }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Access for")).toBeInTheDocument();
    rerender(<AccessBlocks rows={[]} asks={false} />);
    expect(screen.queryByRole("heading")).toBeNull();
    rerender(<AccessBlocks rows={null} asks={false} />);
    expect(screen.getByRole("alert")).toHaveTextContent("could not be loaded");
  });

  it("an employee asks by name, sees their own requests, and no list of brands", async () => {
    actions.requestAccess.mockResolvedValue({ ok: true });
    render(
      <AccessBlocks rows={[request({ mine: true, can_decide: false })]} asks />,
    );
    expect(
      screen.getByRole("list", { name: "Your requests" }),
    ).toHaveTextContent("Demo Foods");
    expect(screen.queryByRole("combobox")).toBeNull();
    const send = screen.getByRole("button", { name: "Send request" });
    await act(async () => fireEvent.click(send));
    expect(actions.requestAccess).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("Brand"), {
      target: { value: "Urban Threads" },
    });
    fireEvent.change(screen.getByLabelText("Why you need it"), {
      target: { value: "Cover" },
    });
    await act(async () => fireEvent.click(send));
    expect(actions.requestAccess).toHaveBeenCalledWith({
      scopeType: "brand",
      reference: "urban-threads",
      reason: "Cover",
    });
    // The same words whether or not there is such a brand.
    expect(screen.getByText(/^Sent\. If the panel has/)).toBeInTheDocument();
  });
});
