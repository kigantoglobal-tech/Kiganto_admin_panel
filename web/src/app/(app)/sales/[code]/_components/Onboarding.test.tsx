import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BrandFormState } from "@/app/(app)/brands/actions";
import type { DealPage } from "../../_lib/data";
import { Onboarding } from "./Onboarding";
import type {
  ChecklistItem,
  OnboardingLoad,
  PlatformAccess,
} from "./Onboarding.data";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("@/components/threads/ThreadBadge", () => ({
  ThreadBadge: ({ label }: { label: string }) => (
    <button type="button" aria-label={`Remarks on ${label}`} />
  ),
}));
const save =
  vi.fn<
    (previous: BrandFormState, data: FormData) => Promise<BrandFormState>
  >();
const tick = vi.fn();
const access =
  vi.fn<
    (previous: BrandFormState, data: FormData) => Promise<BrandFormState>
  >();
const link =
  vi.fn<
    (previous: BrandFormState, data: FormData) => Promise<BrandFormState>
  >();
vi.mock("./Onboarding.actions", () => ({
  saveChecklistItem: (a: BrandFormState, b: FormData) => save(a, b),
  tickChecklistItem: (...args: unknown[]) => tick(...args),
  savePlatformAccess: (a: BrandFormState, b: FormData) => access(a, b),
  addPlatform: vi.fn(),
  linkDealBrand: (a: BrandFormState, b: FormData) => link(a, b),
}));

beforeEach(() => vi.resetAllMocks());
afterEach(cleanup);

const NOW = new Date("2027-01-10T06:00:00Z");
const item = (extra: Partial<ChecklistItem>): ChecklistItem => ({
  id: "i-goals",
  item_code: "goals",
  name: "Goals",
  label: "Goals, success metrics and audience agreed",
  by_panel: false,
  status: "pending",
  waiting_for: null,
  note: null,
  na_reason: null,
  owner_id: "am",
  due_on: "2027-01-20",
  done_by: null,
  done_at: null,
  updated_at: "v1",
  ...extra,
});
const platform = (extra: Partial<PlatformAccess>): PlatformAccess => ({
  id: "p-meta",
  platform: "meta_business",
  status: "not_requested",
  not_needed_reason: null,
  requested_at: null,
  requested_by: null,
  connected_at: null,
  connected_by: null,
  updated_at: "v1",
  updated_by: null,
  ...extra,
});
const BRAND = {
  id: "b1",
  name: "Trial Tea",
  slug: "trial-tea",
  account_manager_id: "am",
};
const started = (
  items: ChecklistItem[],
  extra: Partial<Extract<OnboardingLoad, { state: "started" }>> = {},
): OnboardingLoad => ({
  state: "started",
  brand: BRAND,
  items,
  platforms: [],
  team: [],
  names: { am: "Harish T.", bh: "Bela T." },
  mayEdit: true,
  ...extra,
});
const page = (extra: object = {}) =>
  ({
    deal: {
      id: "d1",
      code: "OPP-0001",
      company_name: "Trial Tea",
      stage: "onboarding",
      brand_id: "b1",
      account_manager_id: "am",
      ...extra,
    },
    sows: [],
    checks: [],
    people: [
      { id: "am", name: "Harish T.", role: "account_manager" },
      { id: "bh", name: "Bela T.", role: "business_head" },
    ],
  }) as unknown as DealPage;
const show = (load: OnboardingLoad, deal: object = {}) => (
  <Onboarding load={load} page={page(deal)} now={NOW} />
);
const row = (name: string) =>
  screen.getByRole("heading", { level: 4, name }).closest("li") as HTMLElement;

describe("the checklist", () => {
  it("shows who, when, why, what is late and what the records miss", () => {
    render(
      show(
        started([
          item({
            id: "i1",
            item_code: "commercials",
            name: "Commercials",
            note: "No contract recorded",
            due_on: "2027-01-08",
          }),
          item({
            id: "i2",
            item_code: "contacts",
            name: "Contacts",
            by_panel: true,
            waiting_for: "Add to the brand's contacts: a day-to-day contact.",
          }),
          item({
            id: "i3",
            status: "not_applicable",
            na_reason: "Set by the group",
            done_by: "bh",
            done_at: "2027-01-09T06:00:00Z",
          }),
          item({
            id: "i4",
            item_code: "signed_scope",
            name: "Signed scope",
            by_panel: true,
            status: "done",
            done_at: "2027-01-09T06:00:00Z",
          }),
          item({ id: "i5", name: "Timeline", owner_id: null, due_on: null }),
        ]),
      ),
    );
    expect(
      screen.getByRole("heading", {
        name: "Checklist: 2 of 5 done or not applicable",
      }),
    ).toBeInTheDocument();
    const commercials = row("1. Commercials");
    expect(commercials).toHaveTextContent("No contract recorded");
    expect(commercials).toHaveTextContent(/Due .*, late/);
    // A missing contract does not stop the tick today.
    expect(
      within(commercials).getByRole("button", {
        name: "Mark as done: Commercials",
      }),
    ).toBeInTheDocument();
    const contacts = row("2. Contacts");
    expect(contacts).toHaveTextContent("a day-to-day contact");
    expect(contacts).toHaveTextContent("Checked by the panel");
    expect(
      within(contacts).queryByRole("button", { name: /^Mark as done/ }),
    ).toBeNull();
    expect(
      within(contacts).getByRole("link", { name: "Open the contacts" }),
    ).toHaveAttribute("href", "/brands/trial-tea");
    expect(row("3. Goals")).toHaveTextContent("Set by Bela T.");
    expect(row("3. Goals")).toHaveTextContent("Set by the group");
    expect(row("4. Signed scope")).toHaveTextContent("Complete in the records");
    expect(row("5. Timeline")).toHaveTextContent(
      "Owner: nobody yet · Due day not set yet",
    );
    expect(
      screen.getByRole("button", { name: "Remarks on Goals · Trial Tea" }),
    ).toBeInTheDocument();
  });

  it("offers a kickoff that is still to come no tick", () => {
    render(
      show(
        started([
          item({
            name: "Kickoff",
            waiting_for: "The kickoff is planned for 20 Jan 2027.",
          }),
        ]),
      ),
    );
    expect(screen.queryByRole("button", { name: /^Mark as done/ })).toBeNull();
  });

  it("ticks the version the page showed", async () => {
    tick.mockResolvedValue({ ok: true, message: "Marked as done." });
    render(show(started([item({})])));
    fireEvent.click(
      screen.getByRole("button", { name: "Mark as done: Goals" }),
    );
    expect(await screen.findByText("Marked as done.")).toBeInTheDocument();
    expect(tick).toHaveBeenCalledWith("i-goals", "v1");
  });

  it("is only read by those who do not write the brand, and once the deal is active", () => {
    const { rerender } = render(show(started([item({})], { mayEdit: false })));
    expect(screen.queryByRole("button", { name: /^Update/ })).toBeNull();
    rerender(show(started([item({})]), { stage: "active" }));
    expect(screen.queryByRole("button", { name: "Update Goals" })).toBeNull();
    expect(screen.getByText(/kept as it is/)).toBeInTheDocument();
  });

  it("gives the panel's own items no Done to choose", () => {
    render(show(started([item({ by_panel: true, status: "done" })])));
    fireEvent.click(screen.getByRole("button", { name: "Update Goals" }));
    const status = screen.getByLabelText("Status");
    expect(
      within(status)
        .getAllByRole("option")
        .map((option) => option.textContent),
    ).toEqual(["Checked by the panel", "Not applicable"]);
    expect(status).toHaveValue("pending");
    expect(
      screen.getByLabelText("Why not applicable"),
    ).toHaveAccessibleDescription(/Never a password\./);
  });

  it("keeps what was typed after a refusal", async () => {
    save.mockImplementation(async (_previous, data) => ({
      fields: { na_reason: "Say why this item is not applicable." },
      values: Object.fromEntries(data) as Record<string, string>,
    }));
    render(show(started([item({})])));
    fireEvent.click(screen.getByRole("button", { name: "Update Goals" }));
    fireEvent.change(screen.getByLabelText("Status"), {
      target: { value: "not_applicable" },
    });
    fireEvent.change(screen.getByLabelText("Owner"), {
      target: { value: "bh" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save item" }));
    await waitFor(() =>
      expect(
        screen.getByLabelText("Why not applicable"),
      ).toHaveAccessibleDescription(/Say why this item is not applicable\./),
    );
    expect(screen.getByLabelText("Status")).toHaveValue("not_applicable");
    expect(screen.getByLabelText("Owner")).toHaveValue("bh");
  });

  it("keeps what was typed when the form is closed and opened again (docs/09 §6)", () => {
    render(show(started([item({})])));
    const toggle = screen.getByRole("button", { name: "Update Goals" });
    fireEvent.click(toggle);
    const reason = screen.getByLabelText("Why not applicable");
    fireEvent.change(reason, { target: { value: "The client has none" } });
    fireEvent.click(toggle);
    expect(reason).not.toBeVisible();
    expect(screen.queryByRole("form", { name: "Update Goals" })).toBeNull();
    fireEvent.click(toggle);
    expect(screen.getByLabelText("Why not applicable")).toHaveValue(
      "The client has none",
    );
  });
  it("never sends the new version with old fields when someone else saved meanwhile", async () => {
    save.mockResolvedValue({ error: "Nothing was changed.", stale: true });
    const { rerender } = render(show(started([item({})])));
    fireEvent.click(screen.getByRole("button", { name: "Update Goals" }));
    rerender(show(started([item({ updated_at: "v2", due_on: "2027-01-25" })])));
    expect(screen.getByLabelText("Due day")).toHaveValue("2027-01-20");
    fireEvent.click(screen.getByRole("button", { name: "Save item" }));
    await waitFor(() => expect(save).toHaveBeenCalledOnce());
    expect(save.mock.calls[0][1].get("seen")).toBe("v1");
    fireEvent.click(
      await screen.findByRole("button", { name: "Load the new values" }),
    );
    expect(screen.getByLabelText("Due day")).toHaveValue("2027-01-25");
  });

  it("goes on from its own save", async () => {
    save.mockResolvedValue({ saved: true, stored: { updated_at: "v2" } });
    render(show(started([item({})])));
    fireEvent.click(screen.getByRole("button", { name: "Update Goals" }));
    const button = () => screen.getByRole("button", { name: "Save item" });
    fireEvent.click(button());
    expect(await screen.findByText("Saved.")).toBeInTheDocument();
    await waitFor(() => expect(button()).toBeEnabled());
    fireEvent.click(button());
    await waitFor(() => expect(save).toHaveBeenCalledTimes(2));
    expect(save.mock.calls[1][1].get("seen")).toBe("v2");
  });
});

describe("the brand and its people", () => {
  it("names the departments without a Team Lead instead of guessing one", () => {
    render(
      show(
        started([
          item({
            item_code: "owners_assigned",
            name: "Owners assigned",
            by_panel: true,
            waiting_for: "Still missing: a Team Lead for SEO.",
          }),
        ]),
      ),
    );
    expect(screen.getByText("No Team Lead on this brand yet.")).toBeVisible();
    expect(
      screen.getAllByText("Still missing: a Team Lead for SEO.").length,
    ).toBeGreaterThan(0);
  });

  it("says when the deal and the brand have different Account Managers", () => {
    render(show(started([item({})]), { account_manager_id: "bh" }));
    expect(screen.getByRole("status")).toHaveTextContent(
      "another Account Manager than the brand",
    );
  });

  it("tells hidden, missing and failed apart", () => {
    const { rerender } = render(show({ state: "hidden", mine: false }));
    expect(
      screen.getByText(/People who work on the brand see its onboarding/),
    ).toBeInTheDocument();
    rerender(show({ state: "before", brand: null, choices: null }));
    expect(screen.getByRole("status")).toHaveTextContent(
      "This deal has no checklist yet.",
    );
    rerender(show({ state: "error" }));
    expect(screen.getByText(/could not be loaded/)).toBeInTheDocument();
  });

  it("tells the deal's Account Manager what to do when the brand has another one", () => {
    render(show({ state: "hidden", mine: true }));
    expect(
      screen.getByText(/Ask the Head of Sales to name one person on both\./),
    ).toBeInTheDocument();
  });

  it("says from the database whether the deal is ready, and underlines the link in its sentence", () => {
    const load: OnboardingLoad = {
      state: "before",
      brand: BRAND,
      choices: null,
    };
    const at = (blocked: string | null) => (
      <Onboarding
        load={load}
        page={{
          ...page({ stage: "sow" }),
          checks: [{ stage: "onboarding", blocked }],
        }}
        now={NOW}
      />
    );
    const { rerender } = render(at(null));
    expect(screen.getByText(/this deal can go to onboarding/)).toBeVisible();
    expect(screen.getByRole("link", { name: "Trial Tea" })).toHaveClass(
      "underline",
    );
    rerender(at("SOW version 2 is not approved yet."));
    expect(
      screen.getByText(
        /Not ready for onboarding yet: SOW version 2 is not approved yet\./,
      ),
    ).toBeVisible();
  });

  it("links a brand that exists, over the one the person was shown", async () => {
    link.mockResolvedValue({ saved: true, stored: { brand_id: "b1" } });
    render(
      show(
        {
          state: "before",
          brand: null,
          choices: [{ id: "b1", name: "Trial Tea" }],
        },
        { stage: "sow", brand_id: null },
      ),
    );
    expect(
      screen.getByText("A new brand is made then, named Trial Tea."),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Link a brand" }));
    fireEvent.change(screen.getByLabelText("Brand"), {
      target: { value: "b1" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save brand" }));
    await waitFor(() => expect(link).toHaveBeenCalledOnce());
    const sent = link.mock.calls[0][1];
    expect([
      sent.get("deal_id"),
      sent.get("brand_id"),
      sent.get("seen"),
    ]).toEqual(["d1", "b1", ""]);
  });

  it("offers no link to those who may not", () => {
    render(
      show(
        { state: "before", brand: null, choices: null },
        { stage: "sow", brand_id: null },
      ),
    );
    expect(screen.queryByRole("button")).toBeNull();
  });
});

describe("platform access", () => {
  const rows = [
    platform({}),
    platform({
      id: "p-ads",
      platform: "google_ads",
      status: "connected",
      requested_at: "2027-01-08T06:00:00Z",
      requested_by: "am",
      connected_at: "2027-01-09T06:00:00Z",
      connected_by: "bh",
    }),
    platform({
      id: "p-yt",
      platform: "youtube",
      status: "not_needed",
      not_needed_reason: "No channel",
      updated_by: "bh",
      updated_at: "2027-01-09T06:00:00Z",
    }),
  ];

  it("shows the state of each platform, with who and when", () => {
    render(show(started([item({})], { platforms: rows })));
    const of = (code: string) =>
      document.querySelector(`[data-platform="${code}"]`);
    expect(of("meta_business")).toHaveTextContent(
      /Meta Business Manager: Not requested.*as a partner/,
    );
    expect(of("google_ads")).toHaveTextContent(
      /Google Ads: Connected.*Request sent by Harish T\..*Confirmed by Bela T\./,
    );
    expect(of("youtube")).toHaveTextContent(
      /YouTube: Not needed.*No channel \(Bela T\./,
    );
  });

  it("has no field for a login or a password (G-07)", () => {
    const { container } = render(
      show(started([item({})], { platforms: rows })),
    );
    for (const button of screen.getAllByRole("button", {
      name: /^(Update (Meta|Google Ads|YouTube)|Add a platform)/,
    }))
      fireEvent.click(button);
    expect(container.querySelector('input[type="password"]')).toBeNull();
    for (const input of screen.getAllByLabelText("Why not needed"))
      expect(input).toHaveAccessibleDescription(/Never a password\./);
    const names = [
      ...container.querySelectorAll("#platform-access [name]"),
    ].map((field) => field.getAttribute("name"));
    expect(new Set(names)).toEqual(
      new Set([
        "id",
        "seen",
        "status",
        "not_needed_reason",
        "brand_id",
        "platform",
      ]),
    );
  });

  it("keeps its version when the page refreshes behind it", async () => {
    access.mockResolvedValue({ error: "Nothing was changed.", stale: true });
    const { rerender } = render(
      show(started([item({})], { platforms: [platform({})] })),
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Update Meta Business Manager" }),
    );
    rerender(
      show(
        started([item({})], {
          platforms: [platform({ updated_at: "v2", status: "request_sent" })],
        }),
      ),
    );
    fireEvent.click(screen.getByRole("button", { name: "Save access" }));
    await waitFor(() => expect(access).toHaveBeenCalledOnce());
    expect(access.mock.calls[0][1].get("seen")).toBe("v1");
    expect(access.mock.calls[0][1].get("status")).toBe("not_requested");
  });
});
