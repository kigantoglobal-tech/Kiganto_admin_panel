import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { APP_ROLES, type AppRole } from "@/lib/enums";
import { formatDate } from "@/lib/format";
import { LeadForm } from "./_components/LeadForm";
import { LeadsList, OnePost } from "./_components/Leads";
import { type LeadPost, problemText, setsLeads } from "./_lib/leads";

/** Who leads what (P5 loose ends C): the list, one post and its form. */

const requireMe = vi.hoisted(() => vi.fn());
vi.mock("@/lib/auth/require-me", () => ({ requireMe }));
const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ rpc }),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

const D = "c0000000-0000-4000-8000-000000000001";
const U = "b0000000-0000-4000-8000-000000000001";
const ISHA = "a0000000-0000-4000-8000-000000000009";
const RAVI = "a0000000-0000-4000-8000-000000000010";
const post = (over: Partial<LeadPost> = {}): LeadPost => ({
  scope: "department",
  id: D,
  name: "SEO",
  unit_name: "Agency",
  people: 3,
  person_id: ISHA,
  person_name: "Isha T.",
  person_role: "team_lead",
  leaves_on: null,
  hint: null,
  problem: null,
  changed_at: "2026-12-01T06:00:00Z",
  changed_by: "Bharat T.",
  ...over,
});
const nobody = post({
  person_id: null,
  person_name: null,
  person_role: null,
  problem: "Nobody leads it",
  changed_at: null,
  changed_by: null,
});
const unit = post({
  scope: "unit",
  id: U,
  name: "Agency",
  person_id: null,
  person_name: null,
  person_role: null,
});
const choices = [
  {
    person_id: ISHA,
    name: "Isha T.",
    role: "team_lead",
    leaves_on: null,
    hint: null,
  },
  {
    person_id: RAVI,
    name: "Ravi T.",
    role: "team_lead",
    leaves_on: "2027-01-05",
    hint: "has not signed in yet",
  },
];
const show = async (p: LeadPost | undefined, role: AppRole) =>
  render(await OnePost({ post: p, role }));

beforeEach(() => {
  vi.clearAllMocks();
  requireMe.mockResolvedValue({});
  rpc.mockResolvedValue({ data: choices, error: null });
});
afterEach(cleanup);

describe("the list", () => {
  it("a lead who has not started yet is no problem, and it says so", () => {
    render(
      <LeadsList
        posts={[post({ hint: "starts on 5 Feb 2027" })]}
        role="founder"
      />,
    );
    expect(screen.getByText(/, starts on 5 Feb 2027$/)).toBeVisible();
    expect(screen.getByText(/Every department has a lead/)).toBeVisible();
  });

  it("says in words that nobody leads a department, and what that means; a unit without a head is no problem", () => {
    render(<LeadsList posts={[unit, nobody]} role="business_head" />);
    expect(screen.getByRole("status")).toHaveTextContent("1 needs a look");
    const table = screen.getByRole("region", { name: "Who leads what" });
    expect(table).toHaveAttribute("tabindex", "0");
    expect(
      within(table).getByText(/^Nobody leads it\. Its handoffs, alerts/),
    ).toBeVisible();
    expect(within(table).getByText(/^No head\./)).toBeVisible();
    // The name of the link holds the word that is seen.
    expect(
      within(table).getByRole("link", { name: "Change who leads SEO" }),
    ).toHaveTextContent("Change");
  });

  it.each(APP_ROLES.filter((r) => !setsLeads(r)))(
    "%s reads it and is offered no change",
    (role) => {
      render(<LeadsList posts={[post()]} role={role} />);
      expect(screen.queryByRole("link", { name: /Change/ })).toBeNull();
      expect(
        screen.getByText(/The Founder and the Business Head set who leads/),
      ).toBeVisible();
    },
  );

  it("a lead who no longer fits is named with the reason", () => {
    expect(
      problemText(post({ problem: "Isha T. no longer works here" })),
    ).toMatch(/^Isha T\. no longer works here\. Its handoffs/);
    expect(problemText(post())).toBeNull();
  });
});

describe("one department", () => {
  it("offers who fits, says what follows, and what stays with the former lead", async () => {
    await show(post(), "business_head");
    expect(rpc).toHaveBeenCalledWith("lead_choices", {
      p_scope: "department",
      p_id: D,
    });
    expect(
      within(screen.getByLabelText("Lead"))
        .getAllByRole("option")
        .map((o) => o.textContent),
    ).toEqual([
      "Nobody",
      "Isha T., Team Lead",
      `Ravi T., Team Lead, last day ${formatDate("2027-01-05")}, has not signed in yet`,
    ]);
    expect(screen.getByText(/^Recurring work:/)).toBeVisible();
    expect(screen.getByText(/^These stay with Isha T\.: tasks/)).toBeVisible();
    expect(
      screen.getByRole("link", { name: "Hand over their work" }),
    ).toHaveAttribute("href", `/handover?person=${ISHA}`);
  });

  it("nobody fits: says what to do first", async () => {
    rpc.mockResolvedValue({ data: [], error: null });
    await show(nobody, "founder");
    expect(screen.getByText(/Nobody fits yet/)).toBeVisible();
    expect(
      screen.getByRole("link", { name: "in this department" }),
    ).toHaveAttribute("href", `/admin/people-roles?department=${D}`);
  });

  it("HR and the Portal Admin get no form, and an unknown one is said", async () => {
    for (const role of ["hr", "portal_admin"] as const) {
      const { container } = await show(post(), role);
      expect(container.querySelector("form")).toBeNull();
      expect(screen.getByText(/You can look, but not change/)).toBeVisible();
      cleanup();
    }
    expect(rpc).not.toHaveBeenCalled();
    await show(undefined, "founder");
    expect(screen.getByText("No such department or unit")).toBeVisible();
    cleanup();
    rpc.mockResolvedValue({ data: null, error: { message: "x" } });
    const { container } = await show(post(), "founder");
    expect(container.querySelector("form")).toBeNull();
    expect(screen.getByText(/could not be loaded/)).toBeVisible();
  });
});

describe("the form", () => {
  const form = (person: string | null, holder = "Isha T.") => (
    <LeadForm
      scope="department"
      id={D}
      name="SEO"
      current={{ person_id: person }}
      holder={holder}
      choices={choices as never}
    />
  );
  const save = () =>
    fireEvent.click(screen.getByRole("button", { name: "Save the lead" }));
  const sent = () => rpc.mock.calls.at(-1)![1];

  it("sends the new lead over the one it was filled with, also when somebody changed it meanwhile", async () => {
    rpc.mockResolvedValue({
      data: null,
      error: {
        code: "P0001",
        details: "stale",
        message: "Someone changed this since you opened the page",
      },
    });
    const { rerender } = render(form(null));
    fireEvent.change(screen.getByLabelText("Lead"), {
      target: { value: RAVI },
    });
    rerender(form(ISHA));
    save();
    await waitFor(() => expect(rpc).toHaveBeenCalled());
    expect(rpc.mock.calls.at(-1)![0]).toBe("set_lead");
    expect(sent()).toEqual({
      p_scope: "department",
      p_id: D,
      p_person: RAVI,
      p_was: null,
    });
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Someone changed this since you opened the page.",
    );
    expect(screen.getByLabelText("Lead")).toHaveValue(RAVI);
    fireEvent.click(
      screen.getByRole("button", { name: "Load the new values" }),
    );
    expect(screen.getByLabelText("Lead")).toHaveValue(ISHA);
  });

  it("after a save the next one starts from what was stored", async () => {
    rpc.mockResolvedValue({ data: { changed: true }, error: null });
    const { rerender } = render(form(ISHA));
    fireEvent.change(screen.getByLabelText("Lead"), {
      target: { value: RAVI },
    });
    save();
    expect(await screen.findByText("Saved. They are told.")).toBeVisible();
    rerender(form(RAVI, "Ravi T."));
    expect(screen.queryByText(/This was changed after/)).toBeNull();
    fireEvent.change(screen.getByLabelText("Lead"), { target: { value: "" } });
    save();
    expect(
      await screen.findByText("Saved. Nobody holds it now."),
    ).toBeVisible();
    expect(sent()).toMatchObject({ p_person: null, p_was: RAVI });
  });

  it("the database's sentence is shown, a technical one never", async () => {
    rpc.mockResolvedValue({
      data: null,
      error: { code: "22023", message: "Ravi T. works in another department" },
    });
    render(form(ISHA));
    save();
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Ravi T. works in another department.",
    );
    rpc.mockResolvedValue({
      data: null,
      error: { code: "42501", message: "permission denied for table people" },
    });
    save();
    expect(
      await screen.findByText("It could not be saved. Try again in a moment."),
    ).toBeVisible();
  });

  it("keeps showing a lead who does not fit any more", () => {
    const gone = "a0000000-0000-4000-8000-0000000000aa";
    render(form(gone, "Dev T."));
    expect(screen.getByLabelText("Lead")).toHaveValue(gone);
    expect(
      screen.getByRole("option", { name: "Dev T., does not fit any more" }),
    ).toBeInTheDocument();
  });
});
