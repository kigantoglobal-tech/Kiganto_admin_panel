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
import { type Receiver, startOf } from "../_lib/template-schema";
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
  stops: [] as unknown[] | null,
  receivers: [] as unknown[],
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    rpc: async (name: string, args: { p_department_id: string }) =>
      name === "recurring_stops"
        ? { data: db.stops, error: db.stops === null ? { code: "x" } : null }
        : name === "recurring_people"
          ? { data: db.receivers, error: null }
          : { data: db.leads.includes(args.p_department_id), error: null },
    from: (table: string) => {
      const chain: Record<string, unknown> = {
        then: (done: (v: unknown) => unknown) =>
          done({
            data: db.tables[table],
            error: db.tables[table] === null ? { code: "x" } : null,
          }),
      };
      for (const step of ["select", "order", "limit", "gte", "in", "eq", "neq"])
        chain[step] = () => chain;
      chain.maybeSingle = async () => ({ data: db.tables[table]?.[0] });
      return chain;
    },
  }),
}));

const SOCIAL = "c0000000-0000-4000-8000-000000000001";
const SEO = "c0000000-0000-4000-8000-000000000002";
const TOP = "c0000000-0000-4000-8000-000000000003";
const ONE = "e0000000-0000-4000-8000-000000000001";
const THREADS = "b0000000-0000-4000-8000-000000000001";
const FITNESS = "b0000000-0000-4000-8000-000000000002";
const TWO = "e0000000-0000-4000-8000-000000000002";
const row = (over: object = {}) => ({
  id: ONE,
  name: "Weekly check",
  department_id: SOCIAL,
  service_id: null,
  recurrence: "FREQ=WEEKLY;BYDAY=MO",
  items: [{ title: "Check the tracking", effort: "s", offset_days: 2 }],
  brand_id: null as string | null,
  instructions: null as string | null,
  due_time: null as string | null,
  starts_on: null as string | null,
  gives_to: "lead" as Receiver,
  person_id: null as string | null,
  for_role: null as string | null,
  active: true,
  department: { name: "Social media" },
  brand: null as { name: string } | null,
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

const gets = (
  name: string,
  checker: string | null,
  template_id = ONE,
  brands: number | null = null,
) => ({ template_id, person: name, checker, brands });

beforeEach(() => {
  vi.clearAllMocks();
  requireMe.mockResolvedValue(meFor("team_lead", "social_media"));
  db.leads = [SOCIAL];
  db.stops = [];
  db.receivers = [gets("Isha", "Chitra")];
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
    brands: [
      { id: FITNESS, name: "Placeholder Fitness", status: "paused" },
      { id: THREADS, name: "Test Threads", status: "active" },
    ],
    settings: [{ value: { start: "09:30", end: "18:30" } }],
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
    expect(card).toHaveTextContent("Goes to Isha. Chitra checks it.");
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

  it("says who gets it and who checks it, whichever way it is given", async () => {
    const whole = { department_id: null, department: null };
    db.tables.task_templates = [
      row({ ...whole, id: "all", gives_to: "role", for_role: "finance" }),
      row({ ...whole, id: "am", gives_to: "brand_managers" }),
      row({ id: "one", gives_to: "person", person_id: "Jai" }),
      row({ ...whole, id: "top", gives_to: "person", person_id: "Asha" }),
      row({ ...whole, id: "none", gives_to: "role", for_role: "talent" }),
      row({ id: "gone", gives_to: "person", person_id: "Omar" }),
    ];
    db.receivers = [
      gets("Meera", "Bharat", "all"),
      gets("Uma", "Bharat", "all"),
      gets("Dev", "Bharat", "am", 1),
      gets("Harish", "Bharat", "am", 4),
      gets("Jai", "Isha", "one"),
      gets("Asha", null, "top"),
    ];
    const { container } = await page();
    const text = (id: string) =>
      container.querySelector(`[data-template="${id}"]`)?.textContent ?? "";
    expect(text("all")).toContain(
      "The whole company · For everybody with the role Finance",
    );
    expect(text("all")).toContain("Goes to Meera and Uma. Bharat checks it.");
    expect(text("all")).toContain("For each of them, the next dates:");
    expect(text("am")).toContain("For the Account Manager of each client");
    expect(text("am")).toContain("Dev (1 client) and Harish (4 clients)");
    expect(text("one")).toContain("Social media · For Jai");
    expect(text("one")).toContain("Goes to Jai. Isha checks it.");
    expect(text("top")).toContain("they approve it themselves");
    expect(text("none")).toContain("Nothing is created: nobody has this role");
    expect(text("gone")).toContain("Nothing is created: this person has left");
    expect(await axeFindings(container)).toEqual([]);
  });

  it("offers the starter list to who may load it", async () => {
    as("business_head");
    await page();
    expect(
      screen.getByRole("link", { name: "download the starter list" }),
    ).toHaveAttribute("href", "/starter/task_templates.csv");
    expect(screen.getByRole("link", { name: "Imports" })).toHaveAttribute(
      "href",
      "/admin/imports",
    );
    cleanup();
    as("team_lead");
    await page();
    expect(screen.queryByRole("link", { name: "Imports" })).toBeNull();
  });

  it("shows the client, the instructions, the first day and the due time", async () => {
    db.tables.task_templates = [
      row({
        brand_id: THREADS,
        brand: { name: "Test Threads" },
        instructions: "Open the sheet.",
        due_time: "15:00:00",
        starts_on: "2027-03-09",
      }),
      row({ id: TWO, brand_id: FITNESS }),
    ];
    const { container } = await page();
    const card = container.querySelector(`[data-template="${ONE}"]`)!;
    expect(card).toHaveTextContent(
      "Every Monday · Social media · Test Threads · From Tue 9 Mar 2027",
    );
    expect(card).toHaveTextContent("Open the sheet.");
    expect(dates()).toBe("2027-03-15 2027-03-22 2027-03-29");
    expect(card).toHaveTextContent("due Wed 17 Mar 2027 at 3:00 pm");
    // A client this person may not open is not "no client".
    expect(
      container.querySelector(`[data-template="${TWO}"]`),
    ).toHaveTextContent("Brand hidden");
    expect(await axeFindings(container)).toEqual([]);
  });

  it("says when the client stops it, and never promises a task then", async () => {
    const ids = ["left", "paused", "ended", "reach", "hidden", "new"];
    db.tables.task_templates = ids.map((id) => row({ id, brand_id: THREADS }));
    db.stops = ids.map((id) => ({
      template_id: id,
      reason: id,
      last_day: null,
    }));
    const { container } = await page({ added: "left" });
    const text = (id: string) =>
      container.querySelector(`[data-template="${id}"]`)?.textContent ?? "";
    expect(text("left")).toContain("Nothing is created: the client has left");
    expect(text("paused")).toContain("It goes on by itself");
    expect(text("ended")).toContain("contract is over");
    expect(text("reach")).toContain("Isha does not have this client");
    expect(text("hidden")).toContain("the client is not active now");
    expect(text("new")).toContain("the client is not active now");
    expect(container).not.toHaveTextContent("next dates");
    expect(screen.getByRole("status")).toHaveTextContent(
      "Added. Nothing is created from it yet.",
    );
    cleanup();
    db.stops = null;
    await page();
    expect(screen.getByRole("alert")).toHaveTextContent("could not be loaded");
  });

  it("shows no date after the client's last day", async () => {
    db.tables.task_templates = [row({ brand_id: THREADS })];
    const until = (last_day: string) =>
      (db.stops = [{ template_id: ONE, reason: null, last_day }]);
    until("2027-03-08");
    await page();
    expect(dates()).toBe("2027-03-01 2027-03-08");
    expect(screen.getByText(/last day is Mon 8 Mar/)).toBeInTheDocument();
    cleanup();
    until("2027-02-28");
    await page();
    expect(dates()).toBe("none");
    expect(screen.getByText(/last day is Sun 28 Feb/)).toBeInTheDocument();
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
    db.tables.task_templates = [row({ starts_on: "2027-03-09" })];
    await page({ added: ONE });
    expect(screen.getByRole("status")).toHaveTextContent(
      "Its first tasks are created 7 days before they are needed.",
    );
    cleanup();
    await page({ added: "made up" });
    expect(screen.queryByRole("status")).toBeNull();
  });
});

describe("adding", () => {
  it("asks who gets it, and offers a Team Lead the people of the department only", async () => {
    actions.save.mockResolvedValue({ error: "No." });
    db.tables.people = [
      person("Isha", "team_lead", { department_id: SOCIAL }),
      person("Jai", "employee", {
        department_id: SOCIAL,
        working_days: [1, 2],
      }),
      person("Leela", "employee", { department_id: SEO }),
    ];
    const { container } = await page({ open: "new" });
    const ways = () =>
      within(box("Who gets the tasks (required)"))
        .getAllByRole("option")
        .map((o) => (o as HTMLOptionElement).value);
    expect(ways()).toEqual(["lead", "person", "role"]);
    type("How often (required)", "day");
    type("Who gets the tasks (required)", "person");
    expect(
      screen.getByText("Choose the person to see who gets the tasks."),
    ).toBeInTheDocument();
    expect(
      within(box("Person (required)"))
        .getAllByRole("option")
        .map((o) => o.textContent),
    ).toEqual(["Choose a person", "Isha (Team Lead)", "Jai (Employee)"]);
    type("Person (required)", "Jai");
    expect(screen.getByText("For Jai, the next dates:")).toBeInTheDocument();
    // Jai works on Mondays and Tuesdays.
    expect(dates()).toBe("2027-03-01 2027-03-02 2027-03-08");
    expect(screen.queryByLabelText(/^Reviewer of task 1/)).toBeNull();
    type("Who gets the tasks (required)", "role");
    expect(screen.queryByLabelText("Brand (optional)")).toBeNull();
    type("Role (required)", "finance");
    expect(screen.getByText(/nobody has this role there/)).toBeInTheDocument();
    type("Role (required)", "employee");
    expect(screen.getByText("For Jai, the next dates:")).toBeInTheDocument();
    expect(await axeFindings(container)).toEqual([]);
    await press("Add recurring work");
    expect(actions.save.mock.calls[0][0]).toMatchObject({
      gives: "role",
      role: "employee",
      department: SOCIAL,
    });
    cleanup();
    as("business_head");
    await page({ open: "new" });
    expect(ways()).toContain("brand_managers");
    type("Who gets the tasks (required)", "brand_managers");
    expect(box("Department (optional)")).toHaveValue("");
    // Without a department the department does not read it.
    expect(box("Instructions (optional)")).toHaveAccessibleDescription(
      /read by who gets the tasks, who checks them and their managers/,
    );
    expect(
      within(box("Department (optional)")).getByRole("option", {
        name: "The whole company",
      }),
    ).toBeInTheDocument();
  });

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
      gives: "lead",
      department: SOCIAL,
      person: "",
      role: "",
      service: "",
      when: "week",
      days: [],
      date: "",
      brand: "",
      instructions: "",
      time: "",
      start: "",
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

  it("asks for the client, the instructions, the time and the first day, and shows what they do", async () => {
    actions.save.mockResolvedValue({
      error: "Nothing was saved. Check the marked fields.",
      fields: { time: "Choose a time in the working day." },
    });
    const { container } = await page({ open: "new" });
    expect(box("Due time (optional)")).toHaveAccessibleDescription(
      /from 9:30 am to 6:30 pm/,
    );
    type("How often (required)", "day");
    type("Instructions (optional)", "Open the sheet.");
    type("First day (optional)", "2027-03-04");
    type("Due time (optional)", "15:00");
    type("Brand (optional)", THREADS);
    expect(dates()).toBe("2027-03-04 2027-03-05 2027-03-06");
    expect(screen.getAllByText(/due at 3:00 pm$/)).toHaveLength(3);
    // A first day that is over changes nothing: the job never looks back.
    type("First day (optional)", "2020-01-01");
    expect(dates()).toBe("2027-03-01 2027-03-02 2027-03-04");
    type("Brand (optional)", FITNESS);
    expect(screen.getByText(/the client is paused/)).toBeInTheDocument();
    await press("Add recurring work");
    expect(actions.save.mock.calls[0][0]).toMatchObject({
      brand: FITNESS,
      instructions: "Open the sheet.",
      time: "15:00",
      start: "2020-01-01",
    });
    expect(box("Instructions (optional)")).toHaveValue("Open the sheet.");
    expect(box("Due time (optional)")).toHaveAccessibleDescription(
      /Choose a time in the working day\.$/,
    );
    expect(await axeFindings(container)).toEqual([]);
  });

  it("half a date or time is not saved as none", async () => {
    await page({ open: "new" });
    Object.defineProperty(box("Due time (optional)"), "validity", {
      value: { badInput: true },
    });
    await press("Add recurring work");
    expect(actions.save).not.toHaveBeenCalled();
    expect(box("Due time (optional)")).toHaveAccessibleDescription(
      /Enter a whole time, or leave it empty\.$/,
    );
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
      company={false}
      people={null}
      services={null}
      brands={null}
      hours={null}
      stop={null}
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

  it("nor over a client or a time somebody else chose meanwhile", async () => {
    const { rerender } = render(form(row()));
    type("Instructions (optional)", "Mine");
    rerender(form(row({ brand_id: THREADS, due_time: "15:00:00" })));
    expect(screen.getByText(/This was changed after/)).toBeInTheDocument();
    actions.save.mockResolvedValue({ error: "Stale.", stale: true });
    await press("Save changes");
    expect(actions.save.mock.calls[0][0]).toMatchObject({
      seen: startOf(row()).version,
      brand: "",
      time: "",
    });
    await press("Load the new values");
    expect(box("Due time (optional)")).toHaveValue("15:00");
    expect(box("Brand (optional)")).toHaveValue(THREADS);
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
    cleanup();
    // Nor does a client disappear that this person may not open.
    render(form(row({ brand_id: THREADS })));
    expect(box("Brand (optional)")).toHaveValue(THREADS);
  });
});
