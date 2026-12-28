import { cleanup, render, screen } from "@testing-library/react";
import {
  cloneElement,
  isValidElement,
  type ReactElement,
  type ReactNode,
} from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { axeFindings } from "@/app/(app)/admin/axe-testing";
import { meFor } from "@/components/layout/testing";
import { APP_ROLES, type AppRole } from "@/lib/enums";
import PeopleRolesPage from "./page";

const requireMe = vi.fn();
vi.mock("@/lib/auth/require-me", () => ({ requireMe: () => requireMe() }));
const load = vi.hoisted(() => ({
  loadUnits: vi.fn(),
  loadManagerChoices: vi.fn(),
  loadGrants: vi.fn(),
  loadLeadPosts: vi.fn(),
  loadLeadChoices: vi.fn(),
  loadPersonChanges: vi.fn(),
  loadNotSignedIn: vi.fn(),
  loadDomains: vi.fn(),
  CHANGES_LIMIT: 100,
}));
vi.mock("./_lib/data", () => load);
const people = vi.hoisted(() => ({
  loadDirectory: vi.fn(),
  loadPerson: vi.fn(),
  loadHrRole: vi.fn(),
  PEOPLE_LIMIT: 1000,
}));
vi.mock("@/app/(app)/people/_lib/data", () => people);
const loadOpenWork = vi.hoisted(() => vi.fn());
vi.mock("@/app/(app)/handover/_lib/data", () => ({ loadOpenWork }));
vi.mock("./actions", () => ({
  savePlace: vi.fn(),
  saveExit: vi.fn(),
  giveRemit: vi.fn(),
  endGrant: vi.fn(),
  saveLead: vi.fn(),
}));
vi.mock("@/app/(app)/people/actions", () => ({ withdrawHrRole: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), replace: vi.fn() }),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const JAI = "a0000000-0000-4000-8000-000000000010";
const U = "b0000000-0000-4000-8000-000000000001";
const SHARED = "b0000000-0000-4000-8000-000000000002";

const POST = {
  scope: "department",
  id: "c0000000-0000-4000-8000-000000000001",
  name: "SEO",
  unit_name: "Agency",
  people: 2,
  person_id: null,
  person_name: null,
  person_role: null,
  leaves_on: null,
  hint: null,
  problem: "Nobody leads it",
  changed_at: null,
  changed_by: null,
};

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
  const children = element.props.children;
  if (children === undefined) return node;
  const done = await resolve(children);
  return cloneElement(
    element,
    undefined,
    ...(Array.isArray(done) ? done : [done]),
  );
}
const page = async (params: Record<string, string> = {}) =>
  render(
    <>
      {await resolve(
        await PeopleRolesPage({ searchParams: Promise.resolve(params) }),
      )}
    </>,
  );
const as = (role: AppRole) => requireMe.mockResolvedValue(meFor(role));
const jai = (over = {}) => ({
  id: JAI,
  name: "Jai T.",
  work_email: "jai.test@kigantoglobal.test",
  role: "employee",
  unit: { id: U, name: "Agency" },
  department: null,
  manager: { id: "m1", name: "Isha T." },
  employment_status: "active",
  exit_on: null,
  ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  as("founder");
  people.loadPerson.mockResolvedValue(jai());
  people.loadHrRole.mockResolvedValue(null);
  people.loadDirectory.mockResolvedValue({
    rows: [
      {
        ...jai(),
        fullName: "Jai Test",
        email: "jai.test@kigantoglobal.test",
        designation: null,
        status: "active",
      },
    ],
    departments: [],
    cut: false,
  });
  load.loadUnits.mockResolvedValue([
    { id: U, code: "agency", name: "Agency", departments: [] },
    { id: SHARED, code: "shared", name: "Shared functions", departments: [] },
  ]);
  load.loadManagerChoices.mockResolvedValue([]);
  load.loadGrants.mockResolvedValue([]);
  load.loadLeadPosts.mockResolvedValue([POST]);
  load.loadLeadChoices.mockResolvedValue([]);
  load.loadPersonChanges.mockResolvedValue([]);
  load.loadNotSignedIn.mockResolvedValue([]);
  load.loadDomains.mockResolvedValue([]);
  loadOpenWork.mockResolvedValue([
    { how: "set", total: 3, one: "task", many: "tasks" },
    { how: "follow", total: 1, one: "leave", many: "leaves" },
  ]);
});
afterEach(cleanup);

describe("/admin/people-roles", () => {
  it.each(APP_ROLES)("%s opens it, or is told who does", async (role) => {
    as(role);
    await page();
    const opens = ["founder", "business_head", "hr", "portal_admin"].includes(
      role,
    );
    expect(
      screen.queryByRole("table", { name: "People and roles" }) !== null,
    ).toBe(opens);
    expect(people.loadDirectory).toHaveBeenCalledTimes(opens ? 1 : 0);
  });

  it.each(APP_ROLES)(
    "who leads what: %s opens it, or is told who does",
    async (role) => {
      as(role);
      const { container } = await page({ view: "leads" });
      const opens = ["founder", "business_head", "hr", "portal_admin"].includes(
        role,
      );
      expect(
        screen.queryByRole("region", { name: "Who leads what" }) !== null,
      ).toBe(opens);
      expect(load.loadLeadPosts).toHaveBeenCalledTimes(opens ? 1 : 0);
      expect(container.querySelector("form")).toBeNull();
    },
  );

  it("the list of people says how many departments need a look, also when that cannot be read", async () => {
    await page();
    expect(
      screen.getByRole("link", { name: "Who leads what (1 to look at)" }),
    ).toHaveAttribute("href", "/admin/people-roles?view=leads");
    cleanup();
    load.loadLeadPosts.mockResolvedValue(null);
    await page();
    expect(screen.getByRole("link", { name: "Who leads what" })).toBeVisible();
    cleanup();
    await page({ view: "leads" });
    expect(
      screen.getByText(/Who leads what could not be loaded/),
    ).toBeVisible();
  });

  it("one department by its link", async () => {
    await page({ view: "leads", department: POST.id });
    expect(
      screen.getByRole("heading", { level: 2, name: "SEO" }),
    ).toBeVisible();
    cleanup();
    await page({ view: "leads", department: JAI });
    expect(screen.getByText("No such department or unit")).toBeVisible();
  });

  it("says who never signed in and since when, and the rules with the domains the reader may know", async () => {
    const one = (n: number, joined_on: string | null) => ({
      id: `n${n}`,
      name: `New ${n} T.`,
      email: `new${n}@kigantoglobal.test`,
      role: "employee",
      joined_on,
    });
    load.loadNotSignedIn.mockResolvedValue([
      one(1, "2020-01-01"),
      one(2, "2099-01-01"),
      one(3, null),
      ...[4, 5, 6, 7].map((n) => one(n, null)),
    ]);
    load.loadDomains.mockResolvedValue(["kigantoglobal.test"]);
    const { container } = await page();
    const lines = [...container.querySelectorAll("[data-not-signed-in]")];
    expect(lines).toHaveLength(7);
    expect(await axeFindings(container)).toEqual([]);
    expect(lines[0]).toHaveTextContent(
      /^new1@kigantoglobal\.testNew 1 T\., EmployeeJoined Wed 1 Jan 2020, \d+ days ago$/,
    );
    expect(lines[1]).toHaveTextContent(/Starts Thu 1 Jan 2099$/);
    expect(lines[2]).toHaveTextContent(/Joining date not entered$/);
    expect(screen.getByText("1 more")).toBeVisible();
    expect(
      screen.getByText(/accepts Google accounts of kigantoglobal\.test/),
    ).toBeVisible();
    expect(screen.getByRole("link", { name: "Add a person" })).toHaveAttribute(
      "href",
      "/people?joiner=new",
    );
    cleanup();
    as("portal_admin");
    load.loadNotSignedIn.mockResolvedValue(null);
    load.loadDomains.mockResolvedValue([]);
    await page();
    expect(
      screen.getByText(/^Who has not signed in yet could not be loaded/),
    ).toBeVisible();
    expect(
      screen.getByText(/accepts the company's Google accounts/),
    ).toBeVisible();
    expect(screen.queryByRole("link", { name: "Add a person" })).toBeNull();
  });

  it("the Portal Admin reads one person and has no form", async () => {
    as("portal_admin");
    const { container } = await page({ person: JAI });
    expect(screen.getByText(/You can look here/)).toBeVisible();
    expect(container.querySelector("form")).toBeNull();
    expect(loadOpenWork).not.toHaveBeenCalled();
  });

  it("who waits to become HR: what they are now, and what each may do about it", async () => {
    const asked = {
      id: "r1",
      status: "pending",
      asked_by: "Bharat T.",
      asked_at: "2026-12-27T05:00:00Z",
      decided_at: null,
      decision_note: null,
      can_decide: false,
      can_withdraw: true,
    };
    people.loadHrRole.mockResolvedValue(asked);
    as("business_head");
    await page({ person: JAI });
    expect(
      screen.getByText(
        /^Their role is Employee now, with none of HR's rights\./,
      ),
    ).toBeVisible();
    expect(screen.getByRole("button", { name: "Take it back" })).toBeVisible();
    expect(screen.queryByRole("link", { name: /Approve/ })).toBeNull();
    expect(screen.getByText(/HR is different: the Founder/)).toBeVisible();
    cleanup();
    people.loadHrRole.mockResolvedValue({
      ...asked,
      can_decide: true,
      can_withdraw: false,
    });
    as("founder");
    await page({ person: JAI });
    expect(
      screen.getByRole("link", { name: "Approve or refuse it" }),
    ).toHaveAttribute("href", "/people?setup_request=r1");
    expect(screen.queryByText(/HR is different/)).toBeNull();
    cleanup();
    people.loadHrRole.mockResolvedValue({
      ...asked,
      status: "declined",
      decided_at: "2026-12-27T06:00:00Z",
      decision_note: "One is enough",
    });
    as("business_head");
    await page({ person: JAI });
    expect(
      screen.getByText(/One is enough\. Their role stays Employee/),
    ).toBeVisible();
    cleanup();
    people.loadHrRole.mockResolvedValue("error");
    await page({ person: JAI });
    expect(screen.getByText(/could not be loaded/)).toBeVisible();
  });

  it("nobody gets a form for themselves", async () => {
    const me = meFor("business_head");
    requireMe.mockResolvedValue(me);
    people.loadPerson.mockResolvedValue(
      jai({ id: me.person.id, role: "business_head" }),
    );
    const { container } = await page({ person: me.person.id });
    expect(screen.getByText(/Nobody changes their own role/)).toBeVisible();
    expect(container.querySelector("form")).toBeNull();
  });

  it("says what is still with the person, and keeps a manager who is not on offer", async () => {
    await page({ person: JAI });
    expect(screen.getByText(/^3 tasks\. Hand this over/)).toBeVisible();
    expect(
      screen.getByRole("link", { name: "Hand over their work" }),
    ).toHaveAttribute("href", `/handover?person=${JAI}`);
    expect(screen.getByLabelText("Manager")).toHaveValue("m1");
  });

  it("HR sees no access; the Founder ends it, and gives an Operations Head only what the role does not", async () => {
    load.loadGrants.mockResolvedValue([
      {
        id: "g1",
        scope: "unit",
        name: "Tech",
        reason: "Covers",
        expires_at: null,
      },
      { id: "g2", scope: "brand", name: null, reason: null, expires_at: null },
    ]);
    as("hr");
    await page({ person: JAI });
    expect(screen.queryByText("Access beyond the role")).toBeNull();
    cleanup();
    as("founder");
    await page({ person: JAI });
    expect(
      screen.getByRole("button", { name: "End access to Tech" }),
    ).toBeVisible();
    expect(screen.getByText("A brand you cannot open")).toBeVisible();
    expect(screen.queryByLabelText("Unit or department")).toBeNull();
    cleanup();
    people.loadPerson.mockResolvedValue(jai({ role: "operations_head" }));
    await page({ person: JAI });
    const more = screen.getByLabelText("Unit or department");
    expect(
      [...more.querySelectorAll("option")].map((option) => option.textContent),
    ).toEqual(["Choose what to oversee", "Shared functions, the whole unit"]);
    expect(
      screen.getByText(/^By role, an Operations Head oversees every unit but/),
    ).toBeVisible();
  });

  it("shows who changed what and when, and says when it could not be read", async () => {
    load.loadPersonChanges.mockResolvedValue([
      {
        changed_at: "2026-12-26T06:00:00Z",
        by_name: "Bharat T.",
        field: "Role",
        from_text: "Employee",
        to_text: "Team Lead",
      },
    ]);
    await page({ person: JAI });
    expect(screen.getByText(/Bharat T\./)).toBeVisible();
    expect(screen.getByText("Role: Employee to Team Lead")).toBeVisible();
    cleanup();
    load.loadPersonChanges.mockResolvedValue(null);
    await page({ person: JAI });
    expect(screen.getByText(/The changes could not be loaded/)).toBeVisible();
    cleanup();
    people.loadPerson.mockResolvedValue(null);
    await page({ person: JAI });
    expect(screen.getByText("No such person")).toBeVisible();
  });
});
