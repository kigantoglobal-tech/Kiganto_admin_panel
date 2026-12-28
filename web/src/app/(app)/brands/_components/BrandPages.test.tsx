import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { BrandHeaderData, BrandRecord } from "../_lib/brand-data";
import { brandParts, brandTabs } from "../_lib/brand";
import type { AdsToday } from "../_lib/ads-today";
import { brandFacts } from "../_lib/list-model";
import { ContactForm, HealthForm } from "./BrandForms";
import { BrandAlerts, BrandHeader } from "./BrandHeader";
import { HistoryList } from "./BrandHistory";
import { LinkList } from "./BrandLinks";
import { brand as brandCard } from "@/components/home/testing";
import { BrandList } from "./BrandList";
import { Contacts, Health, MemberTable } from "./BrandOverview";
import { BrandPartTabs, BrandTabs } from "./BrandParts";
import { AdsFigures, ServicesByUnit } from "./OverviewBlocks";

vi.mock("../actions", () => ({
  addMember: vi.fn(),
  createBrand: vi.fn(),
  endMember: vi.fn(),
  reviewHealth: vi.fn(),
  saveBrand: vi.fn(),
  saveContact: vi.fn(),
  saveLink: vi.fn(),
  saveLinks: vi.fn(),
  setContactArchived: vi.fn(),
  setLinkArchived: vi.fn(),
}));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
}));
// ThreadBadge needs the signed-in shell's providers; its own tests cover it.
vi.mock("@/components/threads/ThreadBadge", () => ({
  ThreadBadge: ({ label }: { label: string }) => (
    <button type="button" aria-label={`Remarks on ${label}`} />
  ),
}));
afterEach(cleanup);

// Fictional (G-13).
const BRAND: BrandRecord = {
  id: "b1",
  slug: "demo-foods",
  name: "Demo Foods",
  kind: "client",
  status: "active",
  health: "red",
  health_reason: "Late approvals",
  health_updated_at: new Date().toISOString(),
  industry: "Snacks",
  city: "Pune",
  website: "https://demo-foods.example",
  client_since: null,
  next_review_on: null,
  drive_folder_url: null,
  notes: null,
  manager: "Harish T.",
  account_manager_id: "p8",
  updated_at: "2026-03-01T05:00:00.123456+00:00",
};
const DATA: BrandHeaderData = {
  services: [
    {
      code: "seo_ai_search",
      name: "SEO",
      department: "seo",
      unit: "agency",
    },
    {
      code: "social_media",
      name: "Social media",
      department: "social_media",
      unit: "agency",
    },
    {
      code: "photography",
      name: "Photography",
      department: "studio",
      unit: "studio",
    },
  ],
  contracts: [
    {
      start_on: "2026-01-01",
      end_on: null,
      renewal_on: "2027-01-01",
      status: "active",
    },
  ],
  facts: {
    bought: [],
    fees: {
      monthly: 3000000,
      missing: 1,
      units: { agency: 3000000, studio: null },
    },
  },
  alerts: [],
};
/** A brand with one contract; its lines are [service, monthly fee]. */
const factsWith = (
  contract: { status?: "active" | "draft" | "paused"; monthly_fee?: number },
  ...lines: [service: "seo" | "studio", fee: number | null][]
) =>
  brandFacts(
    "b1",
    [
      {
        id: "c1",
        brand_id: "b1",
        status: "active",
        start_on: "2026-01-01",
        end_on: null,
        monthly_fee: null,
        one_time_fee: null,
        ...contract,
      },
    ],
    lines.map(([service_id, monthly_fee]) => ({
      contract_id: "c1",
      brand_id: "b1",
      service_id,
      start_on: null,
      end_on: null,
      monthly_fee,
      one_time_fee: null,
    })),
    new Map(
      (
        [
          ["seo", "agency"],
          ["studio", "studio"],
        ] as const
      ).map(([id, unit]) => [
        id,
        { id, code: id, name: id, active: true, department: null, unit },
      ]),
    ),
    "2026-06-01",
  );

describe("the brand header", () => {
  it("shows the Account Manager, since when, health, status and a remark badge", () => {
    render(<BrandHeader brand={{ ...BRAND, client_since: "2026-03-01" }} />);
    const header = screen.getByRole("banner");
    expect(header).toHaveTextContent(
      "Snacks · Pune · client since March 2026 · Account Manager Harish T.",
    );
    expect(header).toHaveTextContent("Red");
    expect(header).not.toHaveTextContent(/not reviewed/i);
    expect(header).not.toHaveTextContent("Internal");
    expect(
      screen.getByRole("button", { name: "Remarks on Demo Foods" }),
    ).toBeInTheDocument();
    expect(header).toHaveAttribute("data-remark-anchor", "brand|b1||");
  });

  it("says Internal for Kiganto's own brand", () => {
    render(<BrandHeader brand={{ ...BRAND, kind: "internal" }} />);
    expect(screen.getByRole("banner")).toHaveTextContent("Internal");
  });

  it("marks a stale or missing health call as not reviewed", () => {
    render(
      <BrandHeader
        brand={{ ...BRAND, health_updated_at: "2026-01-01T00:00:00Z" }}
      />,
    );
    expect(screen.getByRole("banner")).toHaveTextContent(/not reviewed/i);
  });
});

describe("services by unit", () => {
  const show = (
    over: Partial<BrandHeaderData> = {},
    kind: "client" | "internal" = "client",
    minimum: number | null = 3500000,
  ) => {
    cleanup();
    render(
      <ServicesByUnit
        brand={{ slug: "demo-foods", kind }}
        data={{ ...DATA, ...over }}
        minimum={minimum}
      />,
    );
    return (unit: string) =>
      document.querySelector(`[data-unit="${unit}"]`) as HTMLElement;
  };

  it("says of the fee what the matrix on /brands says", () => {
    // The fee stands on the contract, and none on its line.
    let unit = show({
      facts: factsWith({ monthly_fee: 5000000 }, ["seo", null]),
    });
    expect(unit("agency")).toHaveTextContent("₹50,000 a month");
    expect(document.body).not.toHaveTextContent("Under");
    // The contract has more than its line.
    unit = show({
      facts: factsWith({ monthly_fee: 5000000 }, ["seo", 3000000]),
    });
    expect(unit("agency")).toHaveTextContent("₹50,000 a month");
    expect(document.body).not.toHaveTextContent("Under");
    // Of two branches: nobody knows whose the rest is.
    unit = show({
      facts: factsWith(
        { monthly_fee: 9000000 },
        ["seo", 3000000],
        ["studio", 2000000],
      ),
    });
    expect(unit("agency")).toHaveTextContent(
      "share of the fee is not recorded",
    );
    expect(document.body).toHaveTextContent("₹90,000 a month in all");
    // What does not run is not paid.
    unit = show({ facts: factsWith({ status: "paused" }, ["seo", 5000000]) });
    expect(unit("agency")).toHaveTextContent("Paused");
    expect(document.body).not.toHaveTextContent("₹");
    unit = show({ facts: factsWith({ status: "draft" }, ["seo", 5000000]) });
    expect(unit("agency")).toHaveTextContent("Contract in draft");
    unit = show({ facts: null });
    expect(unit("agency")).toHaveTextContent("The fee could not be loaded");
  });

  it("adds the fees of a branch up, says what is missing, and what is under the minimum", () => {
    const unit = show();
    expect(unit("agency")).toHaveTextContent(
      "Kiganto Agency SEO, Social media₹30,000 a month",
    );
    expect(unit("agency")).toHaveTextContent("Under ₹35,000");
    expect(unit("studio")).toHaveTextContent(
      "share of the fee is not recorded",
    );
    expect(document.body).toHaveTextContent(
      "₹30,000 a month in all, 1 service without a fee",
    );
    expect(unit("tech")).toHaveTextContent("Not taken");
    expect(screen.getByText(/renews Fri 1 Jan 2027/)).toBeInTheDocument();
    // Nothing to compare with is not "fine", and not a warning either.
    expect(show({}, "client", null)("agency")).not.toHaveTextContent("Under");
  });

  it("shows no fee and no contract to who may not see them", () => {
    const unit = show({ contracts: "hidden" });
    expect(unit("agency")).toHaveTextContent("SEO, Social media");
    expect(document.body).not.toHaveTextContent(/₹|fee|contract/i);
  });

  it("tells a missing contract from a failed read, and has none for an internal brand", () => {
    show({ contracts: [] });
    expect(screen.getByText("No contract recorded")).toBeInTheDocument();
    show({ contracts: null });
    expect(
      screen.getByText("Contract could not be loaded"),
    ).toBeInTheDocument();
    show({ services: null });
    expect(screen.getByRole("alert")).toHaveTextContent("could not be loaded");
    show({ services: [], contracts: [] }, "internal");
    expect(document.querySelector("[data-brand-contract]")).toBeNull();
  });
});

describe("ads today", () => {
  const today = (over: Partial<AdsToday>): AdsToday => ({
    spend: 50_000,
    notRead: [],
    failed: false,
    at: null,
    capPct: 50,
    cap: 100_000,
    noCap: 0,
    capState: null,
    otherCurrency: 0,
    platforms: [],
    ...over,
  });
  const meta = {
    platform: "meta",
    results: null,
    cost: null,
    roas: null,
  } as const;

  it("names the accounts that were not read, and tells that from a failed read and from no spend", () => {
    const { container, rerender } = render(
      <AdsFigures
        today={today({
          notRead: ["Second"],
          platforms: [{ ...meta, why: "not_read", whyRoas: "not_read" }],
        })}
      />,
    );
    expect(container).toHaveTextContent("1 account not read");
    expect(container).toHaveTextContent(
      "Not read in the last 3 hours: Second.",
    );
    expect(container).toHaveTextContent("Not read yet today ROAS");
    rerender(
      <AdsFigures
        today={today({
          platforms: [{ ...meta, why: "failed", whyRoas: "failed" }],
        })}
      />,
    );
    expect(container).not.toHaveTextContent("Not read");
    expect(container).toHaveTextContent("Could not be loaded ROAS");
    rerender(
      <AdsFigures
        today={today({
          platforms: [{ ...meta, results: 0, why: null, whyRoas: "no_spend" }],
        })}
      />,
    );
    expect(container).toHaveTextContent("Nothing spent yet today ROAS");
  });
});

describe("the tabs", () => {
  it("are links with the current one marked, and the parts of it below", () => {
    const { parts, others } = brandParts("client", "work", [], ["seo"]);
    render(
      <>
        <BrandTabs
          slug="demo-foods"
          tabs={brandTabs()}
          current="scope"
          deeper
        />
        <BrandPartTabs
          slug="demo-foods"
          tab="Services and scope"
          parts={parts}
          others={others}
          current="work"
        />
      </>,
    );
    const nav = screen.getByRole("navigation", { name: "Brand pages" });
    expect(
      within(nav).getByRole("link", { name: "Services and scope" }),
    ).toHaveAttribute("aria-current", "true");
    expect(
      within(nav).getByRole("link", { name: "History" }),
    ).not.toHaveAttribute("aria-current");
    const row = screen.getByRole("navigation", {
      name: "Parts of Services and scope",
    });
    const work = within(row).getByRole("link", { name: "Work" });
    expect(work).toHaveAttribute("href", "/brands/demo-foods?tab=work");
    expect(work).toHaveAttribute("aria-current", "page");
    expect(row).toHaveTextContent("Not in the contract:ContentAds");
  });
});

describe("the alert strip", () => {
  it("lists the brand's alerts, shows nothing without one, and says when it failed", () => {
    const { container, rerender } = render(
      <BrandAlerts slug="demo-foods" view={{ tab: "work" }} alerts={[]} />,
    );
    expect(container).toBeEmptyDOMElement();
    rerender(
      <BrandAlerts
        slug="demo-foods"
        view={{ tab: "work", from: "2026-03-01", to: undefined }}
        alerts={[
          {
            id: "a1",
            title: "Brand turned red: Demo Foods",
            detail: "Red since 4 Mar.",
            severity: "high",
            state: "open",
            first_seen_at: "2026-03-04T05:00:00Z",
          },
        ]}
      />,
    );
    expect(
      screen.getByRole("link", { name: /Brand turned red/ }),
    ).toHaveAttribute(
      "href",
      "/brands/demo-foods?tab=work&from=2026-03-01&alert=a1",
    );
    rerender(<BrandAlerts slug="demo-foods" view={{}} alerts={null} />);
    expect(screen.getByRole("alert")).toHaveTextContent("could not be loaded");
  });
});

describe("health", () => {
  it("asks for the reason only for amber and red", () => {
    render(
      <HealthForm brand={{ ...BRAND, health: "green", health_reason: null }} />,
    );
    expect(screen.queryByLabelText("Reason")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: "Red" }));
    expect(screen.getByLabelText("Reason")).toBeRequired();
    fireEvent.click(screen.getByRole("radio", { name: "Green" }));
    expect(screen.queryByLabelText("Reason")).not.toBeInTheDocument();
  });

  it("keeps the stored reason for its own colour, and asks a new colour for a new one", () => {
    render(<HealthForm brand={{ ...BRAND, health: "amber" }} />);
    expect(screen.getByLabelText("Reason")).toHaveValue("Late approvals");
    fireEvent.click(screen.getByRole("radio", { name: "Red" }));
    expect(screen.getByLabelText("Reason")).toHaveValue("");
    fireEvent.click(screen.getByRole("radio", { name: "Amber" }));
    expect(screen.getByLabelText("Reason")).toHaveValue("Late approvals");
  });

  it("offers the review only to those who may change the brand", () => {
    const { rerender } = render(<Health brand={BRAND} mayEdit={false} />);
    expect(screen.getByText("Late approvals")).toBeInTheDocument();
    expect(screen.queryByText("Review health")).not.toBeInTheDocument();
    rerender(<Health brand={BRAND} mayEdit />);
    expect(screen.getByText("Review health")).toBeInTheDocument();
  });
});

describe("contacts", () => {
  const contact = {
    id: "c1",
    name: "Test Contact",
    designation: "Owner",
    email: null,
    phone: null,
    is_primary: true,
    is_decision_maker: false,
    is_billing: false,
    is_approver: false,
    receives_daily_report: false,
    whatsapp_opt_in: false,
    whatsapp_opt_in_at: null,
    updated_at: "v1",
  };
  it("tells a hidden detail from one that was not given", () => {
    const { rerender } = render(
      <Contacts
        brandId="b1"
        contacts={[contact]}
        seesDetails
        mayEdit={false}
      />,
    );
    expect(screen.getAllByText("Not given")).toHaveLength(2);
    rerender(
      <Contacts
        brandId="b1"
        contacts={[contact]}
        seesDetails={false}
        mayEdit={false}
      />,
    );
    expect(screen.getAllByText("Not shown to you")).toHaveLength(2);
    expect(screen.queryByText("Edit Test Contact")).not.toBeInTheDocument();
    expect(screen.queryByText("Archive Test Contact")).not.toBeInTheDocument();
  });

  it("says that a number said STOP on WhatsApp (P3-T09)", () => {
    const stopped = { ...contact, whatsapp_stopped_at: "2026-12-20T06:00Z" };
    render(
      <Contacts
        brandId="b1"
        contacts={[
          stopped,
          {
            ...stopped,
            id: "c2",
            name: "Second",
            whatsapp_opt_in: true,
            whatsapp_opt_in_at: "2026-12-22T06:00Z",
          },
        ]}
        seesDetails
        mayEdit={false}
      />,
    );
    expect(screen.getAllByText(/Said STOP on WhatsApp on/)).toHaveLength(1);
    expect(screen.getByText(/WhatsApp agreed/)).toBeInTheDocument();
  });

  const other = { ...contact, id: "c2", name: "Second", is_primary: false };
  const show = (contacts: (typeof contact)[]) => {
    cleanup();
    render(<Contacts brandId="b1" contacts={contacts} seesDetails mayEdit />);
  };
  const archive = (name: string) =>
    screen.getByRole("form", { name: `Archive ${name}`, hidden: true });

  it("asks who takes over from the only day-to-day contact, and only then", () => {
    show([contact, other]);
    const next = within(archive("Test Contact")).getByLabelText(
      "New day-to-day contact",
    );
    expect(next).toBeRequired();
    expect(within(next).getByText("Second")).toBeInTheDocument();
    expect(within(next).queryByText("Test Contact")).not.toBeInTheDocument();
    expect(archive("Second").querySelector("select")).toBeNull();
    show([contact, { ...other, is_primary: true }]);
    expect(archive("Test Contact").querySelector("select")).toBeNull();
  });

  it("asks to confirm that the brand will have no contact", () => {
    show([contact]);
    expect(
      within(archive("Test Contact")).getByLabelText(
        "The brand will have no client contact",
      ),
    ).toBeRequired();
    show([contact, other]);
    expect(archive("Test Contact").querySelector("[type=checkbox]")).toBeNull();
  });

  it("says when no day-to-day contact is set", () => {
    show([other]);
    expect(
      screen.getByText(/No day-to-day contact is set/),
    ).toBeInTheDocument();
    show([contact]);
    expect(screen.queryByText(/No day-to-day contact/)).not.toBeInTheDocument();
  });

  it("ticks the day-to-day box on the first contact of a brand", () => {
    const { rerender } = render(<ContactForm brandId="b1" startsPrimary />);
    expect(screen.getByLabelText("Day-to-day contact")).toBeChecked();
    rerender(<ContactForm key="2" brandId="b1" />);
    expect(screen.getByLabelText("Day-to-day contact")).not.toBeChecked();
  });
});

describe("members", () => {
  it("shows current people first, then past ones with their last day", () => {
    render(
      <MemberTable
        mayAssign
        today="2026-03-10"
        members={[
          {
            id: "1",
            person: "Past P.",
            role: "executor",
            department: null,
            from_date: "2025-01-01",
            to_date: "2026-01-31",
          },
          {
            id: "2",
            person: "Now N.",
            role: "team_lead",
            department: "SEO",
            from_date: "2026-01-01",
            to_date: null,
          },
        ]}
      />,
    );
    const rows = screen.getAllByRole("row").slice(1);
    expect(rows[0]).toHaveTextContent("Now N.");
    expect(rows[0]).toHaveTextContent("Current");
    expect(rows[1]).toHaveAttribute("data-member", "past");
    expect(rows[1]).toHaveTextContent("Not set");
    expect(screen.getByText("End Now N.")).toBeInTheDocument();
    expect(screen.queryByText("End Past P.")).not.toBeInTheDocument();
    // A wrong last day can be corrected.
    expect(screen.getByText("Correct Past P.'s last day")).toBeInTheDocument();
    expect(
      rows[1].querySelector<HTMLInputElement>('input[name="to_date"]')?.value,
    ).toBe("2026-01-31");
    expect(
      rows[1].querySelector<HTMLInputElement>('input[name="ended"]')?.value,
    ).toBe("2026-01-31");
    expect(rows[0].querySelector('input[name="ended"]')).toBeNull();
    // A last day that has passed moves only to another day before today (N-1).
    expect(rows[1].querySelector('input[name="to_date"]')).toHaveAttribute(
      "max",
      "2026-03-09",
    );
    expect(rows[1]).toHaveTextContent("another day before today");
    expect(rows[0]).not.toHaveTextContent("another day before today");
    expect(rows[0].querySelector('input[name="to_date"]')).not.toHaveAttribute(
      "max",
    );
  });
});

describe("links", () => {
  it("opens web addresses in a new tab and never links anything else", () => {
    render(
      <LinkList
        brand={{ ...BRAND, website: "javascript:alert(1)" }}
        links={[
          {
            id: "l1",
            kind: "drive_folder",
            label: "Creatives",
            url: "https://drive.example/x",
            updated_at: "v1",
          },
        ]}
        mayEdit={false}
      />,
    );
    const links = screen.getAllByRole("link");
    expect(links).toHaveLength(1);
    expect(links[0]).toHaveAttribute("rel", "noopener noreferrer");
    expect(screen.getByText(/not a web address/)).toBeInTheDocument();
  });
});

describe("history", () => {
  it("says what is missing and never shows a failed read as empty", () => {
    render(
      <HistoryList history={{ events: [], failed: ["sows"], cut: false }} />,
    );
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Data incomplete: SOW versions could not be loaded",
    );
    expect(screen.queryByText("No history yet")).not.toBeInTheDocument();
  });

  it("offers to bring back what is still archived, to who may edit", () => {
    const history = {
      events: [
        {
          id: "1",
          kind: "contact" as const,
          at: "2026-03-01T05:00:00Z",
          text: "Contact archived: Ravi",
          archived: { kind: "contact" as const, id: "c1", name: "Ravi" },
        },
        {
          id: "2",
          kind: "link" as const,
          at: "2026-02-01T05:00:00Z",
          text: "Link archived: Creatives",
          detail: "https://drive.example/a-very-long-address",
        },
      ],
      failed: [],
      cut: false,
    };
    const { rerender } = render(<HistoryList history={history} />);
    expect(screen.getByText("Contact archived: Ravi")).toBeInTheDocument();
    // One long word: without this it scrolls a phone sideways (review L-6).
    expect(screen.getByText(/a-very-long-address/)).toHaveClass(
      "wrap-anywhere",
    );
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    rerender(<HistoryList history={history} mayEdit />);
    expect(screen.getAllByRole("button")).toHaveLength(1);
    expect(
      screen.getByRole("button", { name: "Bring back Ravi" }),
    ).toBeInTheDocument();
  });
});

describe("the list", () => {
  it("shows health, Internal, services, alerts and a badge per brand", () => {
    const row = {
      id: "b1",
      slug: "demo-lab",
      name: "Demo Lab",
      kind: "internal",
      status: "active" as const,
      health: null,
      health_updated_at: null,
      manager: "Harish T.",
      services: [],
      delivery: "none" as const,
      alerts: { recordId: "b1", open: 1, severity: "high" } as never,
      card: brandCard({
        id: "b1",
        slug: "demo-lab",
        name: "Demo Lab",
        health: null,
        links: [],
      }),
    };
    const { rerender } = render(<BrandList brands={[row]} />);
    const item = screen.getByRole("listitem");
    expect(item).toHaveTextContent("Internal");
    expect(item).toHaveTextContent(/not reviewed/i);
    expect(item).toHaveTextContent("No services recorded");
    expect(
      within(item).getByRole("img", { name: /1 open alert on Demo Lab/ }),
    ).toBeInTheDocument();
    expect(
      within(item).getByRole("button", { name: "Remarks on Demo Lab" }),
    ).toBeInTheDocument();
    rerender(<BrandList brands={[{ ...row, services: null }]} />);
    expect(item).toHaveTextContent("Services could not be loaded");
    expect(item).not.toHaveTextContent("No services recorded");
    // Kiganto's own brand has no SOW, so there is nothing to say.
    expect(item.querySelector("[data-delivery]")).toBeNull();
    rerender(
      <BrandList
        brands={[
          {
            ...row,
            kind: "client",
            delivery: { behind: 1, open: 1, done: 2, not_counted: 0 },
          },
        ]}
      />,
    );
    expect(item).toHaveTextContent("This month: 2 of 4 done, 1 behind");
  });
});
