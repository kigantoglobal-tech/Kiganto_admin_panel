import { cleanup, render, screen, within } from "@testing-library/react";
import {
  cloneElement,
  isValidElement,
  type ReactElement,
  type ReactNode,
} from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { meFor } from "@/components/layout/testing";
import type { AppRole } from "@/lib/enums";
import HandoverPage from "./page";

const requireMe = vi.fn();
vi.mock("@/lib/auth/require-me", () => ({ requireMe: () => requireMe() }));
const load = vi.hoisted(() => ({
  loadHandover: vi.fn(),
  loadHandoverHistory: vi.fn(),
  loadHandoverPeople: vi.fn(),
  loadReceivers: vi.fn(),
  HISTORY_LIMIT: 200,
}));
vi.mock("./_lib/data", () => load);
const loadPerson = vi.hoisted(() => vi.fn());
vi.mock("../people/_lib/data", () => ({ loadPerson }));
vi.mock("./actions", () => ({ handOver: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

const ASHA = "a0000000-0000-4000-8000-000000000010";
const LONG = "W".repeat(180);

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
const page = async (person?: string) =>
  render(
    <>
      {await resolve(
        await HandoverPage({ searchParams: Promise.resolve({ person }) }),
      )}
    </>,
  );
const as = (role: AppRole) => requireMe.mockResolvedValue(meFor(role));
const listed = (over = {}) => ({
  id: ASHA,
  name: "Asha T.",
  role: "employee",
  department: "SEO",
  cannotSignIn: false,
  lastDay: null,
  open: 3,
  ...over,
});
const task = (over = {}) => ({
  kind: "task",
  one: "task",
  many: "tasks",
  how: "set",
  total: 1,
  roles: null,
  who: "The Team Lead.",
  records: [{ id: "t1", label: `KG-1 ${LONG}`, detail: null, link: null }],
  ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  as("team_lead");
  load.loadHandoverPeople.mockResolvedValue([listed()]);
  load.loadHandover.mockResolvedValue([task()]);
  load.loadReceivers.mockResolvedValue([]);
  load.loadHandoverHistory.mockResolvedValue([]);
  loadPerson.mockResolvedValue({
    id: ASHA,
    name: "Asha T.",
    role: "employee",
    department: { id: "d", name: "SEO" },
    employment_status: "active",
    exit_on: null,
  });
});
afterEach(cleanup);

describe("/handover", () => {
  it("lists who left first, then who is leaving, then everyone else", async () => {
    load.loadHandoverPeople.mockResolvedValue([
      listed({ id: "1", name: "Gone T.", cannotSignIn: true, open: 2 }),
      listed({ id: "2", name: "Going T.", lastDay: "2055-01-04" }),
      listed({ open: 0 }),
    ]);
    await page();
    expect(
      screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent),
    ).toEqual([
      "Can no longer sign in, with work still open",
      "Leaving",
      "Everyone else",
    ]);
    expect(screen.getByRole("link", { name: "Asha T." })).toHaveAttribute(
      "href",
      `/handover?person=${ASHA}`,
    );
    expect(screen.getByText("Nothing")).toBeVisible();
  });

  it("nobody to hand over for, a broken address and somebody else's report: no access", async () => {
    load.loadHandoverPeople.mockResolvedValue([]);
    await page();
    expect(
      screen.getByRole("heading", { name: "You do not have access to this" }),
    ).toBeVisible();
    cleanup();
    await page("not-an-id");
    expect(screen.getByText(/Work is handed over by/)).toBeVisible();
    cleanup();
    load.loadHandover.mockResolvedValue([]);
    await page(ASHA);
    expect(screen.getByText(/Work is handed over by/)).toBeVisible();
    expect(loadPerson).not.toHaveBeenCalled();
  });

  it("one's own work is the manager's to hand over", async () => {
    const me = meFor("team_lead");
    requireMe.mockResolvedValue(me);
    await page(me.person.id);
    expect(
      screen.getByRole("heading", {
        name: "Your own work is handed over by your manager",
      }),
    ).toBeVisible();
    expect(load.loadHandover).not.toHaveBeenCalled();
  });

  it("shows the work, the last day where it is known, and what was handed over before", async () => {
    loadPerson.mockResolvedValue({
      id: ASHA,
      name: "Asha T.",
      role: "employee",
      department: null,
      employment_status: "notice",
      exit_on: "2055-01-04",
    });
    load.loadHandoverHistory.mockResolvedValue([
      {
        at: "2026-12-26T06:00:00Z",
        by: "Meera T.",
        lines: ["5 tasks to Ravi T."],
      },
    ]);
    await page(ASHA);
    expect(screen.getByText(/Last working day .*2055/)).toBeVisible();
    expect(
      within(screen.getByRole("region", { name: "Tasks (1)" })).getByRole(
        "checkbox",
      ),
    ).toBeVisible();
    expect(
      screen.getByRole("region", { name: "Handed over before" }),
    ).toHaveTextContent("Meera T.5 tasks to Ravi T.");
  });

  it("a lead of another department sees no counts and no history, and is told why", async () => {
    load.loadHandover.mockResolvedValue([task({ total: null })]);
    await page(ASHA);
    expect(screen.getByText(/You see the work you can open/)).toBeVisible();
    expect(screen.queryByText("Handed over before")).toBeNull();
  });

  it("what could not be read is never shown as nothing", async () => {
    load.loadHandover.mockResolvedValue(null);
    await page(ASHA);
    expect(screen.getByText(/could not be loaded/)).toBeVisible();
    cleanup();
    load.loadHandover.mockResolvedValue([task({ total: 0, records: [] })]);
    load.loadHandoverHistory.mockResolvedValue(null);
    await page(ASHA);
    expect(screen.getByText("Nothing to hand over")).toBeVisible();
    expect(
      screen.getByRole("region", { name: "Handed over before" }),
    ).toHaveTextContent("could not be loaded");
  });
});
