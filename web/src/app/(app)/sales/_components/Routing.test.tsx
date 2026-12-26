import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { leadVersion } from "../_lib/lead-model";
import type { Routing, RoutingLead } from "../_lib/leads";
import { RoutingQueue } from "./Routing";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("@/components/threads/ThreadBadge", () => ({
  ThreadBadge: ({ label }: { label: string }) => (
    <button type="button" aria-label={`Remarks on ${label}`} />
  ),
}));
vi.mock("../_lib/leads", () => ({ ROUTING_LIMIT: 100 }));
const assignLead = vi.fn();
const markDuplicate = vi.fn();
const disqualifyLead = vi.fn();
const closeMetaLeads = vi.fn();
vi.mock("../lead-actions", () => ({
  closeMetaLeads: (...args: unknown[]) => closeMetaLeads(...args),
  assignLead: (...args: unknown[]) => assignLead(...args),
  markDuplicate: (...args: unknown[]) => markDuplicate(...args),
  disqualifyLead: (...args: unknown[]) => disqualifyLead(...args),
}));

const NOW = new Date("2027-01-04T06:00:00Z");
const LEAD: RoutingLead = {
  id: "c0000000-0000-4000-8000-000000000001",
  code: "OPP-0001",
  company_name: "<b>Demo</b> Foods",
  contact_name: null,
  contact_email: "riya@demo-foods.test",
  contact_phone: "+91 00000 12345",
  source: "website",
  source_detail: null,
  city: null,
  services_interested: ["social_media"],
  created_at: "2027-01-04T05:00:00Z",
  stage: "lead",
  owner_id: null,
  qualification: "unqualified",
  duplicate_of: null,
  facts: {
    lead_id: "l1",
    enquiry: "See https://evil.test\n<script>alert(1)</script>",
    assign_due_at: "2027-01-04T07:00:00Z",
    assign_minutes_left: 60,
    contact_due_at: "2027-01-04T09:00:00Z",
    contact_minutes_left: 180,
  },
  duplicates: {
    lead_id: "l1",
    deals: [
      {
        code: "OPP-0002",
        company_name: "Demo Foods",
        stage: "contacted",
        reasons: ["email", "phone"],
      },
    ],
    visible: 1,
    capped: false,
    hidden: false,
  },
};
const ROUTING: Routing = {
  leads: [LEAD],
  cut: false,
  owners: [{ value: "e1", label: "Farhan T." }],
  services: [{ code: "social_media", name: "Social media management" }],
  meta: { waiting: 0, lost: 0, newest_at: null },
};
const show = (change: Partial<Routing> = {}, canRoute = true) => (
  <RoutingQueue
    routing={{ ...ROUTING, ...change }}
    canRoute={canRoute}
    now={NOW}
  />
);

beforeEach(() => {
  for (const mock of [
    assignLead,
    markDuplicate,
    disqualifyLead,
    closeMetaLeads,
    refresh,
  ])
    mock.mockReset();
});
afterEach(cleanup);

describe("a lead to assign", () => {
  it("shows a stranger's words as text: no link, no markup", () => {
    const { container } = render(show());
    expect(
      screen.getByRole("link", { name: "<b>Demo</b> Foods" }),
    ).toBeTruthy();
    expect(
      screen.getByRole("group", { name: "What they wrote" }).textContent,
    ).toBe("See https://evil.test\n<script>alert(1)</script>");
    const hrefs = [...container.querySelectorAll("a")].map((a) =>
      a.getAttribute("href"),
    );
    expect(hrefs).toEqual(["/sales/OPP-0001", "/sales/OPP-0002"]);
    expect(container.querySelector("script")).toBeNull();
  });
  it("shows the time left, the duplicate with its reason, and the service by name", () => {
    render(show());
    expect(screen.getByText("Time to assign: 1 h left")).toBeTruthy();
    expect(screen.getByText(/same email, same phone number/)).toBeTruthy();
    expect(screen.getByText("Social media management")).toBeTruthy();
  });
  it("says only that a hidden deal exists", () => {
    const hidden = {
      lead_id: "l1",
      deals: [],
      visible: 0,
      capped: false,
      hidden: true,
    };
    render(show({ leads: [{ ...LEAD, duplicates: hidden }] }));
    expect(screen.getByText(/There is a deal you cannot see/)).toBeTruthy();
    expect(screen.queryByText(/same/i, { selector: "li" })).toBeNull();
  });
  it("shows missing answers as missing", () => {
    render(
      show({
        leads: [{ ...LEAD, facts: null, duplicates: null }],
        meta: null,
      }),
    );
    expect(screen.getByText("Time to assign: not known")).toBeTruthy();
    expect(screen.getByText(/duplicates could not be looked up/)).toBeTruthy();
    expect(
      screen.getByText(/Whether leads from Meta are waiting is not known/),
    ).toBeTruthy();
  });
  it("gives the Founder no buttons", () => {
    render(show({}, false));
    expect(screen.queryByRole("form")).toBeNull();
    expect(screen.queryByRole("button", { name: "Disqualify" })).toBeNull();
  });
});

describe("many look-alikes and leads from Meta", () => {
  it("says how many deals the short list leaves out (M-3)", () => {
    const many = { ...LEAD.duplicates!, visible: 34 };
    const { rerender } = render(
      show({ leads: [{ ...LEAD, duplicates: many }] }),
    );
    expect(screen.getByText("and 33 more")).toBeTruthy();
    rerender(
      show({
        leads: [
          { ...LEAD, duplicates: { ...many, visible: 50, capped: true } },
        ],
      }),
    );
    expect(screen.getByText("and at least 49 more")).toBeTruthy();
  });
  it("tells waiting from lost, and closes only what is on the page (L-5)", async () => {
    const meta = {
      waiting: 1,
      lost: 2,
      newest_at: "2027-01-04T05:00:00+00:00",
    };
    closeMetaLeads.mockResolvedValue({ ok: true, message: "Done." });
    const view = render(show({ meta }));
    const box = view.container.querySelector("[data-meta-leads]")!;
    expect(box.textContent).toContain(
      "1 lead from Meta could not be read yet.",
    );
    expect(box.textContent).toContain(
      "2 leads from Meta could not be read and will not come by themselves.",
    );
    fireEvent.click(
      screen.getByRole("button", { name: /^They are all added/ }),
    );
    await waitFor(() =>
      expect(closeMetaLeads).toHaveBeenCalledWith(3, meta.newest_at),
    );
    await waitFor(() =>
      expect(
        view.container.querySelector("[data-lead-notice]")?.textContent,
      ).toBe("Done."),
    );
    cleanup();
    render(show({ meta }, false));
    expect(
      screen.queryByRole("button", { name: /^They are all added/ }),
    ).toBeNull();
  });
});

describe("the forms", () => {
  const assign = () => {
    const form = screen.getByRole("form", { name: "Assign OPP-0001" });
    fireEvent.change(within(form).getByLabelText("Lead owner (required)"), {
      target: { value: "e1" },
    });
    fireEvent.click(within(form).getByRole("button", { name: "Assign" }));
  };
  const REF = { id: LEAD.id, code: LEAD.code };

  it("says what was done above the list, also when the lead leaves it", async () => {
    assignLead.mockResolvedValue({
      ok: true,
      message: "OPP-0001 has an owner now.",
      base: "x",
    });
    const view = render(show());
    assign();
    await waitFor(() => expect(refresh).toHaveBeenCalled());
    expect(assignLead).toHaveBeenCalledWith(
      REF,
      { owner_id: "e1" },
      leadVersion(LEAD),
    );
    view.rerender(show({ leads: [] }));
    const notice = view.container.querySelector("[data-lead-notice]");
    expect(notice?.textContent).toBe("OPP-0001 has an owner now.");
    expect(document.activeElement).toBe(notice);
    expect(screen.getByText("Every lead has an owner.")).toBeTruthy();
  });

  it("an open form keeps the version it was filled from when the page gets a newer lead", async () => {
    disqualifyLead.mockResolvedValue({
      ok: false,
      error: "Someone changed this",
    });
    const view = render(show());
    fireEvent.click(screen.getByRole("button", { name: "Disqualify" }));
    fireEvent.change(screen.getByLabelText("Reason (required)"), {
      target: { value: "Not a business" },
    });
    view.rerender(show({ leads: [{ ...LEAD, stage: "contacted" }] }));
    fireEvent.click(
      screen.getByRole("button", { name: "Disqualify the lead" }),
    );
    await waitFor(() => expect(disqualifyLead).toHaveBeenCalled());
    expect(disqualifyLead.mock.calls[0]).toEqual([
      REF,
      { reason: "Not a business" },
      leadVersion(LEAD),
    ]);
    expect(
      (screen.getByLabelText("Reason (required)") as HTMLTextAreaElement).value,
    ).toBe("Not a business");
    // Only after the person asks for it is the newer lead taken over.
    fireEvent.click(
      await screen.findByRole("button", { name: "Load the new values" }),
    );
    disqualifyLead.mockResolvedValue({ ok: true });
    fireEvent.click(screen.getByRole("button", { name: "Disqualify" }));
    fireEvent.click(
      screen.getByRole("button", { name: "Disqualify the lead" }),
    );
    await waitFor(() => expect(disqualifyLead).toHaveBeenCalledTimes(2));
    expect(disqualifyLead.mock.calls[1][2]).toBe(
      leadVersion({ ...LEAD, stage: "contacted" }),
    );
  });

  it("suggests the likely duplicate and leaves the choice to the person", async () => {
    markDuplicate.mockResolvedValue({
      ok: false,
      error: "No",
      fields: { code: "No" },
    });
    render(show());
    fireEvent.click(screen.getByRole("button", { name: "Mark as duplicate" }));
    const code = screen.getByLabelText(
      "The deal it repeats (required)",
    ) as HTMLInputElement;
    expect(code.value).toBe("OPP-0002");
    fireEvent.change(code, { target: { value: "OPP-0003" } });
    fireEvent.click(screen.getByRole("button", { name: "Save the mark" }));
    await waitFor(() =>
      expect(markDuplicate).toHaveBeenCalledWith(
        REF,
        { code: "OPP-0003" },
        leadVersion(LEAD),
      ),
    );
    expect(code.value).toBe("OPP-0003");
  });
});
