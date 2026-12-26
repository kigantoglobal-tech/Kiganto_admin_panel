import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { meFor } from "@/components/layout/testing";
import type { Creator, Entry } from "./_lib/data";
import CampaignPage from "./campaigns/[id]/page";
import EntryPage from "./campaigns/[id]/creators/[entry]/page";
import NewCampaignPage from "./campaigns/new/page";
import CreatorPage from "./creators/[id]/page";
import NewCreatorPage from "./creators/new/page";
import InfluencersPage from "./page";

const requireMe = vi.fn();
vi.mock("@/lib/auth/require-me", () => ({ requireMe: () => requireMe() }));
const data = vi.hoisted(() => ({
  loadPoolRights: vi.fn(),
  loadSectors: vi.fn(),
  loadCreators: vi.fn(),
  loadCreator: vi.fn(),
  loadContact: vi.fn(),
  loadOutreach: vi.fn(),
  loadAboutOptions: vi.fn(),
  loadCampaigns: vi.fn(),
  loadCampaign: vi.fn(),
  loadCampaignRights: vi.fn(),
  canFileCampaigns: vi.fn(),
  loadCampaignOptions: vi.fn(),
  loadEntries: vi.fn(),
  loadEntry: vi.fn(),
  loadCreatorEntries: vi.fn(),
  loadRights: vi.fn(),
  loadCreatorChoices: vi.fn(),
}));
vi.mock("./_lib/data", () => ({ ...data, LIST_LIMIT: 300 }));
const server = vi.hoisted(() => ({
  sent: [] as Record<string, string>[],
  fields: {} as Record<string, string>,
}));
vi.mock("./actions", () => {
  const refuse = async (_previous: object, form: FormData) => {
    const values = Object.fromEntries(form) as Record<string, string>;
    server.sent.push(values);
    return { error: "Refused", values, fields: server.fields };
  };
  return Object.fromEntries(
    "createCreator saveProfile saveContact saveAssessment logOutreach updateOutreach createCampaign saveCampaign addCreator moveEntry goLive savePlan saveFee saveDisclosure saveResults saveRights"
      .split(" ")
      .map((name) => [name, refuse]),
  );
});
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
}));
vi.mock("@/components/threads/ThreadBadge", () => ({
  ThreadBadge: (props: {
    label: string;
    recordType: string;
    recordId: string | null;
    anchor: string;
  }) => (
    <button
      type="button"
      aria-label={`Remarks on ${props.label}`}
      data-key={`${props.recordType}|${props.recordId}|${props.anchor}`}
    />
  ),
}));
vi.mock("@/components/threads/PageRemarksBar", () => ({
  PageRemarksBar: ({ pageKey }: { pageKey: string }) => (
    <button type="button">Remarks on this page: {pageKey}</button>
  ),
}));

const ID = "e2e57000-0000-4000-8000-000000000001";
const CAMPAIGN_ID = "e2e57000-0000-4000-8000-0000000000c1";
const ENTRY_ID = "e2e57000-0000-4000-8000-0000000000e1";
const BRAND = "b0000000-0000-4000-8000-000000000001";
const SECTOR = "e2e57000-0000-4000-8000-0000000000a1";
const CREATOR: Creator = {
  id: ID,
  name: "Fixture creator",
  handle: "@fixture",
  platform: "instagram",
  profile_url: "javascript:alert(1)",
  sector_id: SECTOR,
  sector: { id: SECTOR, name: "Food" },
  categories: null,
  city: null,
  followers: null,
  avg_views: 45_000,
  engagement_rate: null,
  rate_card: { reel: 1_500_000 },
  internal_score: null,
  status: "active",
  last_outreach_at: null,
};
const CAMPAIGN = {
  id: CAMPAIGN_ID,
  name: "Snack launch",
  objective: null,
  budget: null,
  start_on: null,
  end_on: null,
  status: "live",
  brand_id: BRAND,
  brand: { id: BRAND, slug: "demo-foods", name: "Demo Foods" },
  owner_id: null,
  owner: null,
};
const ENTRY: Entry = {
  id: ENTRY_ID,
  campaign_id: CAMPAIGN_ID,
  creator_id: ID,
  creator: {
    id: ID,
    name: "Fixture creator",
    handle: "@fixture",
    platform: "instagram",
  },
  status: "submitted",
  fee: null,
  deliverables: null,
  due_on: null,
  received_on: null,
  live_url: null,
  disclosure_ok: null,
  approved: null,
  usage_rights_until: null,
  rights_doc_url: null,
  reach: null,
  engagements: null,
  clicks: null,
  leads: null,
};
const RIGHTS = { write: false, client: false, teamLead: false, lead: false };
const POOL = { outreach: true, edit: true, contacts: true };
const NO_POOL = { outreach: false, edit: false, contacts: false };
const CONTACT = {
  contact_email: "fixture@creators.test",
  contact_phone: "0000071001",
  manager_name: null,
};
const NO_ACCESS = "You do not have access to this";

beforeEach(() => {
  requireMe.mockReset();
  requireMe.mockResolvedValue(meFor("team_lead", "influencer"));
  for (const load of Object.values(data)) load.mockReset();
  server.sent.length = 0;
  server.fields = {};
  data.loadPoolRights.mockResolvedValue(POOL);
  data.canFileCampaigns.mockResolvedValue(true);
  data.loadSectors.mockResolvedValue([
    { id: SECTOR, label: "Food" },
    { id: "s2", label: "Travel" },
  ]);
  data.loadAboutOptions.mockResolvedValue([]);
  data.loadCampaignOptions.mockResolvedValue({ brands: [], owners: [] });
  data.loadCreatorChoices.mockResolvedValue([]);
  data.loadCreatorEntries.mockResolvedValue([]);
  data.loadOutreach.mockResolvedValue([]);
});
afterEach(cleanup);

/** The test renderer cannot run the async tab panels, so they are awaited first. */
async function settle(node: React.ReactNode): Promise<React.ReactNode> {
  if (Array.isArray(node))
    return Promise.all(
      node.map(async (child, i) => (
        <React.Fragment key={i}>{await settle(child)}</React.Fragment>
      )),
    );
  if (!React.isValidElement<{ children?: React.ReactNode }>(node)) return node;
  const type = node.type;
  if (typeof type === "function" && type.constructor.name === "AsyncFunction")
    return settle(
      await (type as (props: object) => Promise<React.ReactNode>)(node.props),
    );
  if (node.props.children === undefined) return node;
  return React.cloneElement(node, undefined, await settle(node.props.children));
}
const list = async (params: Record<string, string> = {}) =>
  render(
    <>
      {await settle(
        await InfluencersPage({ searchParams: Promise.resolve(params) }),
      )}
    </>,
  );

describe("/agency/influencers", () => {
  it.each([
    "hr",
    "talent",
    "finance",
    "sales_exec",
    "sales_ops",
    "portal_admin",
  ] as const)("is not for %s (docs/04 §3)", async (role) => {
    requireMe.mockResolvedValue(meFor(role));
    await list();
    expect(screen.getByRole("heading", { name: NO_ACCESS })).toBeVisible();
    for (const load of Object.values(data)) expect(load).not.toHaveBeenCalled();
  });

  it("shows creators with missing numbers as missing, their campaigns and their badge", async () => {
    data.loadCreators.mockResolvedValue([
      {
        ...CREATOR,
        campaigns: [
          { id: "1", campaign: { brand: { name: "Demo Foods" } } },
          { id: "2", campaign: { brand: { name: "Demo Foods" } } },
        ],
      },
    ]);
    await list();
    const row = within(
      screen.getByRole("table", { name: "Creators" }),
    ).getAllByRole("row")[1];
    const cells = within(row)
      .getAllByRole("cell")
      .map((c) => c.textContent);
    expect(cells.slice(0, 10)).toEqual([
      "Fixture creator @fixture · City not recorded",
      "Food",
      "Instagram",
      "Not recorded",
      "45,000",
      "Not recorded",
      "2",
      "Demo Foods",
      "Not scored",
      "Not contacted",
    ]);
    expect(
      within(row).getByRole("button", { name: "Remarks on Fixture creator" }),
    ).toHaveAttribute("data-key", `page|null|creator:${ID}`);
    expect(screen.getByRole("link", { name: "New creator" })).toBeVisible();
  });

  it("reads the filters from the URL and ignores bad values", async () => {
    data.loadCreators.mockResolvedValue([]);
    await list({ sector: SECTOR, platform: "youtube", reach: "10k-1l" });
    expect(data.loadCreators).toHaveBeenLastCalledWith({
      sector: SECTOR,
      platform: "youtube",
      reach: "10k-1l",
    });
    expect(screen.getByLabelText("Sector")).toHaveValue(SECTOR);
    expect(screen.getByLabelText("Reach (followers)")).toHaveValue("10k-1l");
    expect(screen.getByText("No creators match these filters")).toBeVisible();
    cleanup();
    await list({ sector: "x' or 1=1", platform: "orkut", reach: "9" });
    expect(data.loadCreators).toHaveBeenLastCalledWith({
      sector: null,
      platform: null,
      reach: null,
    });
  });

  it("opens on campaigns, without outreach or New creator, for who does not read the database", async () => {
    requireMe.mockResolvedValue(meFor("account_manager"));
    data.loadPoolRights.mockResolvedValue(NO_POOL);
    data.canFileCampaigns.mockResolvedValue(false);
    data.loadCampaigns.mockResolvedValue([
      { ...CAMPAIGN, creators: [{ status: "rejected" }] },
    ]);
    await list({ tab: "outreach" });
    expect(data.loadOutreach).not.toHaveBeenCalled();
    for (const name of ["Outreach", "New creator", "New campaign"])
      expect(screen.queryByRole("link", { name })).toBeNull();
    const table = screen.getByRole("table", { name: "Campaigns" });
    expect(within(table).getByRole("cell", { name: "None" })).toBeVisible();
    expect(
      within(table).getByRole("button", { name: "Remarks on Snack launch" }),
    ).toHaveAttribute(
      "data-key",
      `brand|${BRAND}|influencer_campaign:${CAMPAIGN_ID}`,
    );
  });

  it("marks usage rights that ended, are missing, or have no agreement", async () => {
    data.loadRights.mockResolvedValue([
      {
        ...ENTRY,
        status: "live",
        usage_rights_until: "2020-01-06",
        campaign: CAMPAIGN,
      },
      { ...ENTRY, id: "e2", status: "contracted", campaign: null },
    ]);
    await list({ tab: "rights", state: "nonsense" });
    expect(data.loadRights.mock.calls[0][0]).toBe("all");
    expect(screen.getByText(/^Ended .*2020$/)).toBeVisible();
    expect(
      within(screen.getByRole("table")).getByText("End date not recorded"),
    ).toBeVisible();
    expect(screen.getAllByText("Not linked")).toHaveLength(2);
    expect(screen.getByText("Campaign hidden")).toBeVisible();
  });

  it("shows the error state when the database cannot answer", async () => {
    data.loadOutreach.mockResolvedValue(null);
    await list({ tab: "outreach", state: "due" });
    expect(data.loadOutreach.mock.calls[0][0]).toEqual({ filter: "due" });
    expect(screen.getByRole("alert")).toHaveTextContent(
      "The outreach could not be loaded",
    );
  });
});

describe("a creator", () => {
  const open = async (id = ID) =>
    render(await CreatorPage({ params: Promise.resolve({ id }) }));

  it("shows contact details only when the database gives them", async () => {
    data.loadCreator.mockResolvedValue(CREATOR);
    data.loadContact.mockResolvedValue(CONTACT);
    await open();
    expect(screen.getByText("0000071001")).toBeVisible();
    cleanup();
    requireMe.mockResolvedValue(meFor("sales_head"));
    data.loadPoolRights.mockResolvedValue({ ...NO_POOL, outreach: true });
    data.loadContact.mockResolvedValue("hidden");
    await open();
    expect(
      screen.getByText(/Your role does not see contact details/),
    ).toBeVisible();
    expect(document.body.innerHTML).not.toMatch(/creators\.test|0000071001/);
    expect(screen.queryByRole("form")).toBeNull();
  });

  it("never links an address that is not https", async () => {
    data.loadPoolRights.mockResolvedValue(NO_POOL);
    data.loadCreator.mockResolvedValue(CREATOR);
    data.loadContact.mockResolvedValue("hidden");
    await open();
    expect(screen.getByText("No link recorded")).toBeVisible();
    expect(document.body.innerHTML).not.toContain("javascript:");
  });

  it("leaves the score and do not use to the lead side", async () => {
    data.loadCreator.mockResolvedValue(CREATOR);
    data.loadContact.mockResolvedValue(CONTACT);
    await open();
    expect(screen.getByRole("form", { name: "Score and use" })).toBeVisible();
    cleanup();
    requireMe.mockResolvedValue(meFor("employee", "influencer"));
    await open();
    expect(screen.queryByRole("form", { name: "Score and use" })).toBeNull();
    expect(screen.getByRole("form", { name: "Profile" })).toBeVisible();
  });

  it("says the same for a creator that is missing, hidden, or no id at all", async () => {
    data.loadCreator.mockResolvedValue(null);
    await open();
    const hidden = document.body.textContent;
    cleanup();
    await open("nonsense");
    expect(document.body.textContent).toBe(hidden);
    expect(hidden).toContain("This creator is not available");
  });
});

describe("a creator in a campaign", () => {
  const open = async (
    entry: Partial<Entry>,
    rights: Partial<typeof RIGHTS> = {},
  ) => {
    data.loadCampaign.mockResolvedValue(CAMPAIGN);
    data.loadEntry.mockResolvedValue({ ...ENTRY, ...entry });
    data.loadCampaignRights.mockResolvedValue({ ...RIGHTS, ...rights });
    render(
      await EntryPage({
        params: Promise.resolve({ id: CAMPAIGN_ID, entry: ENTRY_ID }),
      }),
    );
  };
  const forms = () =>
    screen.queryAllByRole("form").map((f) => f.getAttribute("aria-label"));

  it("gives a reader the facts and no form", async () => {
    await open({});
    expect(forms()).toEqual([]);
    expect(screen.getByText("Not agreed")).toBeVisible();
    expect(screen.getByText("Not written yet")).toBeVisible();
  });

  it("gives the Account Manager the client's answer only", async () => {
    await open({}, { client: true });
    expect(forms()).toEqual(["Next step"]);
    expect(
      within(screen.getByRole("form", { name: "Next step" }))
        .getAllByRole("button")
        .map((b) => b.textContent),
    ).toEqual(["Client accepted", "Client rejected"]);
  });

  it("gives the Employee everything but the fee and the checks", async () => {
    const live = {
      status: "live" as const,
      live_url: "https://social.example/p/1",
      fee: 0,
    };
    await open(live, { write: true });
    expect(forms()).toEqual([
      "Next step",
      "Deliverables and dates",
      "Live post and results",
      "Usage rights",
    ]);
    expect(screen.queryByLabelText("Content due")).toBeNull();
    cleanup();
    await open(live, { write: true, lead: true, teamLead: true });
    expect(forms()).toContain("Agreed fee");
    expect(forms()).toContain("Disclosure check");
    expect(screen.getByLabelText("Content received")).toBeVisible();
  });

  it("sends the step with the status it was offered on", async () => {
    await open({}, { client: true });
    fireEvent.click(screen.getByRole("button", { name: "Client rejected" }));
    await screen.findByText("Refused");
    expect(server.sent).toEqual([
      { id: ENTRY_ID, from: "submitted", to: "rejected" },
    ]);
  });
});

describe("a campaign", () => {
  it("adds only agreed fees, counts the missing ones and offers creators while it is open", async () => {
    data.loadCampaignRights.mockResolvedValue({ ...RIGHTS, write: true });
    data.loadCampaign.mockResolvedValue(CAMPAIGN);
    data.loadEntries.mockResolvedValue([
      ENTRY,
      { ...ENTRY, id: "e2", status: "contracted", fee: 4_000_000 },
    ]);
    data.loadCreatorChoices.mockResolvedValue([{ id: "x", label: "Other" }]);
    const open = async () =>
      render(
        await CampaignPage({ params: Promise.resolve({ id: CAMPAIGN_ID }) }),
      );
    await open();
    expect(
      screen.getByText("₹40,000 for 1 creator, 1 without a fee yet"),
    ).toBeVisible();
    expect(screen.getByRole("form", { name: "Add a creator" })).toBeVisible();
    cleanup();
    data.loadCampaign.mockResolvedValue({ ...CAMPAIGN, status: "cancelled" });
    await open();
    expect(screen.queryByRole("form", { name: "Add a creator" })).toBeNull();
    expect(screen.getByText(/This campaign is over/)).toBeVisible();
  });
});

describe("a refused save keeps what the person chose", () => {
  async function refusedTwice(button: string, change: () => void) {
    change();
    fireEvent.click(screen.getByRole("button", { name: button }));
    await waitFor(() => expect(server.sent).toHaveLength(1));
    await screen.findByText("Refused");
    fireEvent.click(screen.getByRole("button", { name: button }));
    await waitFor(() => expect(server.sent).toHaveLength(2));
    expect(server.sent[1]).toEqual(server.sent[0]);
    return server.sent[0];
  }
  const set = (label: string, value: string) =>
    fireEvent.change(screen.getByLabelText(label), { target: { value } });

  it("on a new creator", async () => {
    server.fields = { handle: "Enter the handle." };
    render(await NewCreatorPage());
    const first = await refusedTwice("Add creator", () => {
      set("Name", "Fixture");
      set("Sector", "s2");
      set("Main platform", "youtube");
      set("Reel", "15,000");
      set("Phone number (optional)", "0000071001");
    });
    expect(first).toMatchObject({
      name: "Fixture",
      sector_id: "s2",
      platform: "youtube",
      rate_reel: "15,000",
      contact_phone: "0000071001",
    });
    expect(screen.getByLabelText("Handle")).toHaveAccessibleDescription(
      "Such as @name. Enter the handle.",
    );
  });

  it("on a contact, tick box included", async () => {
    data.loadCreator.mockResolvedValue(CREATOR);
    data.loadContact.mockResolvedValue("hidden");
    data.loadOutreach.mockResolvedValue([
      {
        id: "o1",
        at: "2026-12-24T10:00:00Z",
        channel: "email",
        responded: false,
        responded_at: null,
        outcome: null,
        follow_up_on: "2020-01-06",
        creator: { id: ID, name: CREATOR.name },
        brand_id: null,
        brand: null,
        campaign_id: null,
        campaign: null,
        by: null,
      },
    ]);
    render(await CreatorPage({ params: Promise.resolve({ id: ID }) }));
    expect(screen.getByText(/^Follow up .*, due$/)).toBeVisible();
    // The form sits in a closed <details>: open it as a person would.
    document.querySelector("details")!.open = true;
    const sent = await refusedTwice("Save contact", () =>
      fireEvent.click(screen.getByLabelText("They replied")),
    );
    expect(sent.responded).toBe("on");
    expect(screen.getByLabelText("They replied")).toBeChecked();
  });
});

describe("the forms to add", () => {
  it("are not offered to who may not add", async () => {
    data.loadPoolRights.mockResolvedValue({ ...POOL, edit: false });
    data.canFileCampaigns.mockResolvedValue(false);
    render(await NewCreatorPage());
    render(await NewCampaignPage());
    expect(screen.getAllByRole("heading", { name: NO_ACCESS })).toHaveLength(2);
    expect(screen.queryByRole("form")).toBeNull();
  });
});
