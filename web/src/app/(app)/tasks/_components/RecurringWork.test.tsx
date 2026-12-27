import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { isValidElement, type ReactElement, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  axeFindings,
  namesWithoutTheirText,
} from "@/app/(app)/admin/axe-testing";
import type { BrandFormState } from "@/app/(app)/brands/actions";
import { meFor } from "@/components/layout/testing";
import type { AppRole } from "@/lib/enums";
import { startOf } from "../_lib/template-schema";
import { RecurringWork } from "./RecurringWork";
import { TemplateForm } from "./TemplateForm";

const requireMe = vi.fn();
vi.mock("@/lib/auth/require-me", () => ({ requireMe: () => requireMe() }));
const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("@/app/(app)/updates/_lib/dates", async (original) => ({
  ...(await original<typeof import("@/app/(app)/updates/_lib/dates")>()),
  // A Sunday; the job of tonight starts with Monday 1 March 2027.
  istToday: () => "2027-02-28",
}));
const actions = vi.hoisted(() => ({ save: vi.fn(), toggle: vi.fn() }));
vi.mock("../template-actions", () => ({
  saveTemplate: (input: unknown) => actions.save(input),
  switchTemplate: (_: unknown, form: FormData) =>
    actions.toggle(Object.fromEntries(form)),
}));
const db = vi.hoisted(() => ({
  tables: {} as Record<string, unknown[] | null>,
  leads: [] as string[],
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    rpc: async (_: string, args: { p_department_id: string }) => ({
      data: db.leads.includes(args.p_department_id),
      error: null,
    }),
    from: (table: string) => {
      const chain: Record<string, unknown> = {
        then: (done: (v: unknown) => unknown) =>
          done({
            data: db.tables[table],
            error: db.tables[table] === null ? { code: "x" } : null,
          }),
      };
      for (const step of ["select", "order", "limit", "gte", "in"])
        chain[step] = () => chain;
      return chain;
    },
  }),
}));

const SOCIAL = "c0000000-0000-4000-8000-000000000001";
const SEO = "c0000000-0000-4000-8000-000000000002";
const TOP = "c0000000-0000-4000-8000-000000000003";
const ONE = "e0000000-0000-4000-8000-000000000001";
const TWO = "e0000000-0000-4000-8000-000000000002";
const row = (over: object = {}) => ({
  id: ONE,
  name: "Weekly check",
  department_id: SOCIAL,
  service_id: null,
  recurrence: "FREQ=WEEKLY;BYDAY=MO",
  items: [{ title: "Check the tracking", effort: "s", offset_days: 2 }],
  active: true,
  department: { name: "Social media" },
  ...over,
});
const person = (id: string, role: string, over: object = {}) => ({
  id,
  full_name: `${id} Test`,
  display_name: id,
  role,
  employment_status: "active",
  working_days: [1, 2, 3, 4, 5, 6],
  ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  requireMe.mockResolvedValue(meFor("team_lead", "social_media"));
  db.leads = [SOCIAL];
  db.tables = {
    task_templates: [row()],
    departments: [
      { id: SEO, name: "SEO", active: true, lead_person_id: null },
      {
        id: SOCIAL,
        name: "Social media",
        active: true,
        lead_person_id: "Isha",
      },
      { id: TOP, name: "Management", active: true, lead_person_id: "Asha" },
    ],
    holidays: [{ day: "2027-03-03" }],
    people: [person("Isha", "team_lead"), person("Asha", "founder")],
    services: [
      { id: "a0000000-0000-4000-8000-0000000000a1", name: "SEO care" },
    ],
  };
});
afterEach(cleanup);

/** Server components in the tree are async: resolve them, then render. */
async function resolve(node: ReactNode): Promise<ReactNode> {
  if (Array.isArray(node)) return Promise.all(node.map(resolve));
  if (!isValidElement(node)) return node;
  const element = node as ReactElement<{ children?: ReactNode }>;
  if (
    typeof element.type === "function" &&
    element.type.constructor.name === "AsyncFunction"
  )
    return resolve(
      await (element.type as (p: unknown) => Promise<ReactNode>)(element.props),
    );
  return node;
}
const page = async (props: { open?: string; added?: string } = {}) =>
  render(<>{await resolve(await RecurringWork(props))}</>);
const as = (role: AppRole) => requireMe.mockResolvedValue(meFor(role));
const box = (name: string | RegExp) => screen.getByLabelText(name);
const type = (name: string | RegExp, value: string) =>
  fireEvent.change(box(name), { target: { value } });
const press = async (name: string | RegExp) => {
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name }));
  });
};
const dates = () =>
  document.querySelector("[data-next-dates]")?.getAttribute("data-next-dates");

describe("the list", () => {
  it("says what is created, for whom, and the next three dates with their due day", async () => {
    const { container } = await page();
    const card = container.querySelector(`[data-template="${ONE}"]`)!;
    expect(card).toHaveTextContent("Every Monday · Social media");
    expect(card).toHaveTextContent("For Isha, the next dates:");
    expect(dates()).toBe("2027-03-01 2027-03-08 2027-03-15");
    // Two working days later, over the holiday of Wednesday the 3rd.
    expect(card).toHaveTextContent("Mon 1 Mar 2027, due Thu 4 Mar 2027");
    expect(
      screen.getByRole("link", { name: "Change Weekly check" }),
    ).toHaveAttribute("href", `/tasks?tab=templates&open=${ONE}`);
    expect(await axeFindings(container)).toEqual([]);
    expect(namesWithoutTheirText(container)).toEqual([]);
  });

  it("says why nothing is created", async () => {
    db.tables.task_templates = [
      row({ department_id: SEO, department: { name: "SEO" } }),
      row({ id: TWO, department_id: TOP, department: { name: "Management" } }),
      row({ id: "3", department_id: null, department: null }),
      row({ id: "4", active: false }),
      row({ id: "5", items: [{ title: "" }] }),
      row({ id: "6", recurrence: "FREQ=YEARLY" }),
    ];
    const { container } = await page();
    const text = (id: string) =>
      container.querySelector(`[data-template="${id}"]`)?.textContent ?? "";
    expect(text(ONE)).toContain("Nothing is created: SEO has no lead.");
    expect(text(TWO)).toContain("the Founder leads Management");
    expect(text("3")).toContain("It belongs to no department");
    expect(text("4")).toContain("Switched off · Every Monday");
    expect(text("4")).not.toContain("next dates");
    expect(text("5")).toContain("No tasks in it, so it creates nothing.");
    expect(text("6")).toContain('the rule "FREQ=YEARLY" is not understood');
  });

  it("a Team Lead changes their own department's only", async () => {
    db.tables.task_templates = [
      row(),
      row({ id: TWO, name: "SEO report", department_id: SEO }),
    ];
    await page();
    expect(
      screen.getByRole("link", { name: "Add recurring work" }),
    ).toHaveAttribute("href", "/tasks?tab=templates&open=new");
    expect(
      screen.getAllByRole("button").map((b) => b.getAttribute("aria-label")),
    ).toEqual(["Switch off Weekly check"]);
    cleanup();
    await page({ open: TWO });
    expect(screen.getByText(/not yours to change/)).toBeInTheDocument();
    expect(screen.queryByRole("form")).toBeNull();
  });

  it("the Business Head and the Founder change every one; who may not write reads, and gets no form", async () => {
    db.leads = [];
    for (const role of ["business_head", "founder"] as const) {
      as(role);
      await page({ open: "new" });
      expect(
        within(box("Department (required)")).getAllByRole("option"),
      ).toHaveLength(4);
      cleanup();
    }
    for (const role of ["employee", "sales_head", "team_lead"] as const) {
      as(role);
      await page({ open: "new" });
      expect(screen.queryByRole("form"), role).toBeNull();
      expect(screen.queryByRole("button"), role).toBeNull();
      expect(
        screen.getByText(/Team Lead of the department, the Business Head/),
      ).toBeInTheDocument();
      expect(screen.getByText("Weekly check")).toBeInTheDocument();
      cleanup();
    }
  });

  it("empty and not loaded are not the same", async () => {
    db.tables.task_templates = [];
    await page();
    expect(screen.getByText("No recurring work yet")).toBeInTheDocument();
    cleanup();
    db.tables.holidays = null;
    await page();
    expect(screen.getByRole("alert")).toHaveTextContent("could not be loaded");
  });

  it("switches off and on again, and says a refusal", async () => {
    actions.toggle.mockResolvedValue({ error: "Nothing was changed." });
    await page();
    await press("Switch off Weekly check");
    expect(actions.toggle).toHaveBeenCalledWith({ id: ONE, on: "no" });
    expect(screen.getByRole("alert")).toHaveTextContent("Nothing was changed.");
    cleanup();
    db.tables.task_templates = [row({ active: false })];
    await page();
    await press("Switch on Weekly check");
    expect(actions.toggle).toHaveBeenLastCalledWith({ id: ONE, on: "yes" });
  });

  it("says that a new one was added", async () => {
    await page({ added: ONE });
    expect(screen.getByRole("status")).toHaveTextContent(
      "Added. Its first tasks are created tonight, for the next 7 days.",
    );
    cleanup();
    await page({ added: "made up" });
    expect(screen.queryByRole("status")).toBeNull();
  });
});

describe("adding", () => {
  it("asks in plain words, never for a rule, and shows the next dates as they are chosen", async () => {
    const { container } = await page({ open: "new" });
    expect(container.textContent).not.toMatch(/RRULE|FREQ/);
    // The one department this person leads is chosen.
    expect(box("Department (required)")).toHaveValue(SOCIAL);
    expect(
      screen.getByText("Choose how often to see the next dates."),
    ).toBeInTheDocument();

    type("How often (required)", "day");
    // Wednesday the 3rd is a holiday.
    expect(dates()).toBe("2027-03-01 2027-03-02 2027-03-04");
    expect(
      screen.getByText(/Days off and holidays are left out/),
    ).toBeVisible();

    type("How often (required)", "week");
    fireEvent.click(screen.getByRole("checkbox", { name: "Sunday" }));
    expect(dates()).toBe("2027-03-07 2027-03-14 2027-03-21");
    expect(screen.getByText(/due Mon 8 Mar/)).toBeInTheDocument();

    type("How often (required)", "month");
    type("On this day of the month (required)", "31");
    expect(dates()).toBe("2027-03-31 2027-05-31 2027-07-31");
    expect(
      screen.getByText(/A month without day 31 is left out/),
    ).toBeVisible();
    type("On this day of the month (required)", "-1");
    expect(dates()).toBe("2027-03-31 2027-04-30 2027-05-31");
    expect(screen.queryByText(/is left out/)).toBeNull();
    expect(await axeFindings(container)).toEqual([]);
  });

  it("a refused save keeps every field and says what is missing beside it", async () => {
    actions.save.mockResolvedValue({
      error: "Nothing was saved. Check the marked fields.",
      fields: { "tasks.1.title": "Say what the task is.", days: "Choose one." },
    });
    const { container } = await page({ open: "new" });
    type("Name (required)", "Monday work");
    type("How often (required)", "week");
    type("Task 1 (required)", "Check the tracking");
    await press("Add a task");
    expect(box("Task 2 (required)")).toHaveFocus();
    type("Effort of task 2", "l");
    await press("Add recurring work");
    expect(actions.save).toHaveBeenCalledWith({
      id: null,
      seen: null,
      name: "Monday work",
      department: SOCIAL,
      service: "",
      when: "week",
      days: [],
      date: "",
      tasks: [
        {
          from: null,
          title: "Check the tracking",
          effort: "s",
          offset: "0",
          reviewer: "",
        },
        { from: null, title: "", effort: "l", offset: "0", reviewer: "" },
      ],
    });
    expect(box("Name (required)")).toHaveValue("Monday work");
    expect(box("Task 1 (required)")).toHaveValue("Check the tracking");
    expect(box("Effort of task 2")).toHaveValue("l");
    expect(box("Task 2 (required)")).toHaveAccessibleDescription(
      "Say what the task is.",
    );
    expect(screen.getByRole("group")).toHaveAccessibleDescription(
      /Choose one\.$/,
    );
    expect(await axeFindings(container)).toEqual([]);
    await press("Take out task 1");
    expect(box("Task 1 (required)")).toHaveValue("");
    expect(box("Effort of task 1")).toHaveValue("l");
    expect(screen.queryByText("Say what the task is.")).toBeNull();
  });

  it("two quick presses are one save", async () => {
    let done: (state: BrandFormState) => void = () => {};
    actions.save.mockImplementation(
      () => new Promise((resolved) => (done = resolved)),
    );
    await page({ open: "new" });
    const form = screen.getByRole("form", { name: "Add recurring work" });
    await act(async () => {
      fireEvent.submit(form);
      fireEvent.submit(form);
    });
    expect(actions.save).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Saving" })).toBeDisabled();
    await act(async () => done({ error: "No." }));
    await act(async () => fireEvent.submit(form));
    expect(actions.save).toHaveBeenCalledTimes(2);
    // React holds back other saves while one is open, so none is left for the next test.
    await act(async () => done({ error: "No." }));
  });
});

describe("changing", () => {
  const form = (stored: ReturnType<typeof row>) => (
    <TemplateForm
      template={startOf(stored)}
      teams={[{ id: SOCIAL, label: "Social media" }]}
      services={null}
      leads={{ [SOCIAL]: { name: "Isha", problem: null, weekdays: [1, 2] } }}
      holidays={[]}
      today="2027-02-28"
    />
  );

  it("a rule from an import stays, readable, until another is chosen", async () => {
    actions.save.mockResolvedValue({ error: "No." });
    db.tables.task_templates = [
      row({ recurrence: "FREQ=MONTHLY;BYMONTHDAY=1,15" }),
    ];
    await page({ open: ONE });
    expect(box("How often (required)")).toHaveValue("kept");
    expect(
      screen.getByRole("option", {
        name: "As it is now: Days 1 and 15 of every month",
      }),
    ).toBeInTheDocument();
    expect(dates()).toBe("2027-03-01 2027-03-15 2027-04-01");
    await press("Save changes");
    expect(actions.save.mock.calls[0][0]).toMatchObject({
      id: ONE,
      when: "kept",
    });
    expect(
      screen.getByText(/Tasks that were created already stay/),
    ).toBeInTheDocument();
  });

  it("an open form never saves over a newer row: what was typed stays until the new values are asked for", async () => {
    const { rerender } = render(form(row()));
    type("Name (required)", "My name");
    rerender(form(row({ name: "Their name" })));
    expect(screen.getByText(/This was changed after/)).toBeInTheDocument();
    expect(box("Name (required)")).toHaveValue("My name");
    actions.save.mockResolvedValue({ error: "Stale.", stale: true });
    await press("Save changes");
    // Still the version the fields were filled from.
    expect(actions.save.mock.calls[0][0].seen).toBe(startOf(row()).version);
    await press("Load the new values");
    expect(box("Name (required)")).toHaveValue("Their name");
    expect(screen.queryByText(/This was changed after/)).toBeNull();
  });

  it("switching it off beside an open form is no change of the form", () => {
    const { rerender } = render(form(row()));
    rerender(form(row({ active: false })));
    expect(screen.queryByText(/This was changed after/)).toBeNull();
  });

  it("after a save it goes on from what was stored", async () => {
    const stored = row({
      name: "Weekly check",
      items: [
        { title: "Check the tracking", effort: "s", offset_days: 2 },
        { title: "Tell the client", effort: "s", offset_days: 0 },
      ],
    });
    actions.save.mockResolvedValue({ saved: true, stored: startOf(stored) });
    render(form(row()));
    await press("Add a task");
    type("Task 2 (required)", " Tell the client ");
    await press("Save changes");
    expect(box("Task 2 (required)")).toHaveValue("Tell the client");
    await press("Save changes");
    expect(actions.save.mock.calls[1][0]).toMatchObject({
      seen: startOf(stored).version,
      tasks: [{ from: 0 }, { from: 1 }],
    });
  });

  it("the service it has stays when the list did not load", () => {
    render(form(row({ service_id: "a0000000-0000-4000-8000-0000000000a1" })));
    expect(box("Service (optional)")).toHaveValue(
      "a0000000-0000-4000-8000-0000000000a1",
    );
  });
});
