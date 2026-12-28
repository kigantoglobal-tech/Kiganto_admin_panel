import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import {
  cloneElement,
  isValidElement,
  type ReactElement,
  type ReactNode,
} from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { meFor } from "@/components/layout/testing";
import { AUTOSAVE_MS } from "./_components/JoinerSetupPanel";
import PeoplePage from "./page";

// The page with its real panel, read again as a live refresh does it: what HR typed in the private step is nowhere but
// in the open panel, so the panel has to stay.
vi.mock("@/lib/auth/require-me", () => ({
  requireMe: async () => meFor("hr", "hr"),
}));
const db = vi.hoisted(() => ({ from: vi.fn(), rpc: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => db }));
const address = vi.hoisted(() => ({ joiner: "new" }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), replace: vi.fn(), push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(address),
}));
vi.mock("@/components/layout/PageBar", () => ({ PageBar: () => null }));
vi.mock("@/components/threads/ThreadBadge", () => ({
  ThreadBadge: () => null,
}));
vi.mock("./_components/JoinerApprovalCard", () => ({
  JoinerApprovalWindow: () => null,
}));
vi.mock("./_components/SetupRequestCard", () => ({
  SetupRequestWindow: () => null,
}));
const saveJoinerDraft = vi.fn();
const saveJoinerPrivate = vi.fn();
vi.mock("./_components/JoinerSetupPanel.actions", () => ({
  saveJoinerDraft: (input: unknown) => saveJoinerDraft(input),
  saveJoinerPrivate: (input: unknown) => saveJoinerPrivate(input),
  checkJoinerEmail: async () => ({
    ok: true,
    checks: [{ code: "domain", ok: true, blocking: true, text: "Allowed" }],
  }),
  loadJoinerPrivateStatus: async () => ({ ok: true, filled: {} }),
}));

const SHEET = "f9100000-0000-4000-8000-000000000001";
const OTHER = "f9100000-0000-4000-8000-000000000002";
const PHONE = "+91 00000 11111";
const row = (over: object = {}) => ({
  id: SHEET,
  work_email: "asha@kigantoglobal.test",
  full_name: "Asha Rao",
  role: "employee",
  status: "draft",
  step: 2,
  draft: {},
  updated_at: "2027-01-01T05:00:00.123456+00:00",
  ...over,
});
let tables: Record<string, Record<string, unknown>[]>;
let broken: string | null;

beforeEach(() => {
  vi.useFakeTimers();
  address.joiner = "new";
  broken = null;
  tables = {};
  sessionStorage.clear();
  localStorage.clear();
  saveJoinerPrivate.mockReset().mockResolvedValue({ ok: true });
  saveJoinerDraft.mockReset().mockResolvedValue({
    ok: true,
    id: SHEET,
    checks: null,
    savedAt: "2027-01-01T05:00:00.123456+00:00",
  });
  vi.spyOn(window.history, "replaceState").mockImplementation((_, __, url) => {
    address.joiner = String(url).split("joiner=")[1] ?? "";
  });
  db.rpc.mockResolvedValue({ data: [], error: null });
  db.from.mockImplementation((table: string) => {
    let rows = tables[table] ?? [];
    const answer = () =>
      broken === table
        ? { data: null, error: { code: "XX000" } }
        : { data: rows, error: null };
    const chain: Record<string, unknown> = {
      then: (done: (r: unknown) => unknown) => done(answer()),
      maybeSingle: async () => ({ ...answer(), data: rows[0] ?? null }),
      eq: (column: string, value: unknown) => {
        rows = rows.filter((r) => !(column in r) || r[column] === value);
        return chain;
      },
    };
    for (const name of ["select", "neq", "in", "is", "order", "range", "limit"])
      chain[name] = () => chain;
    return chain;
  });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** Server components in the tree are async: resolve them, then render. */
async function resolve(node: ReactNode): Promise<ReactNode> {
  if (!isValidElement(node)) return node;
  const el = node as ReactElement<{ children?: ReactNode }>;
  if (
    typeof el.type === "function" &&
    el.type.constructor.name === "AsyncFunction"
  )
    return resolve(
      await (el.type as (p: unknown) => Promise<ReactNode>)(el.props),
    );
  const children = el.props.children;
  if (children === undefined) return node;
  return Array.isArray(children)
    ? cloneElement(
        el,
        undefined,
        ...(await Promise.all(children.map((c) => resolve(c as ReactNode)))),
      )
    : cloneElement(el, undefined, await resolve(children));
}
/** The page as the server answers it for the address of now. */
const page = async () =>
  resolve(
    await PeoplePage({
      searchParams: Promise.resolve({ joiner: address.joiner }),
    }),
  );
const wait = (ms: number) => act(async () => void vi.advanceTimersByTime(ms));
const phone = () => screen.getByLabelText(/Personal phone/);

async function typeNewJoiner() {
  const shown = render(await page());
  fireEvent.change(screen.getByLabelText(/Work email/), {
    target: { value: "asha@kigantoglobal.test" },
  });
  fireEvent.change(screen.getByLabelText(/Full name/), {
    target: { value: "Asha Rao" },
  });
  fireEvent.click(screen.getByRole("button", { name: /^2 Private/ }));
  fireEvent.change(phone(), { target: { value: PHONE } });
  await wait(600);
  await wait(AUTOSAVE_MS + 10);
  expect(saveJoinerDraft).toHaveBeenCalled();
  expect(address.joiner).toBe(SHEET);
  tables.joiner_setups_public = [row()];
  return shown;
}

it("keeps the typed private details when the page is read again under the address of the saved sheet", async () => {
  const shown = await typeNewJoiner();
  await act(async () => shown.rerender(await page()));
  expect(phone()).toHaveValue(PHONE);
  // And at the next change of somebody else, as often as it comes.
  tables.joiner_setups_public = [row({ step: 3 })];
  await act(async () => shown.rerender(await page()));
  expect(phone()).toHaveValue(PHONE);
});

it("keeps them while the page cannot read the sheet, and stores them nowhere", async () => {
  const shown = await typeNewJoiner();
  for (const table of ["joiner_setups_public", "people"]) {
    broken = table;
    await act(async () => shown.rerender(await page()));
    expect(phone()).toHaveValue(PHONE);
  }
  broken = null;
  await act(async () => shown.rerender(await page()));
  expect(phone()).toHaveValue(PHONE);
  expect(JSON.stringify(saveJoinerDraft.mock.calls)).not.toContain("11111");
  expect(JSON.stringify([{ ...sessionStorage }, { ...localStorage }])).toBe(
    "[{},{}]",
  );
  expect(address.joiner).not.toContain("11111");
});

it("takes them along when somebody else creates the person meanwhile", async () => {
  const shown = await typeNewJoiner();
  tables.joiner_setups_public = [
    row({ status: "created", person_id: "p1", created_person_at: null }),
  ];
  tables.people = [{ id: "p1", full_name: "Asha Rao", display_name: null }];
  await act(async () => shown.rerender(await page()));
  expect(phone()).toHaveValue(PHONE);
  await act(async () => {
    fireEvent.click(
      screen.getByRole("button", { name: "Save the private details" }),
    );
  });
  expect(saveJoinerPrivate).toHaveBeenCalledWith({
    id: SHEET,
    private: expect.objectContaining({ personal_phone: PHONE }),
  });
  expect(phone()).toHaveValue("");
});

it("another joiner, and a second new one, start with an empty panel", async () => {
  const shown = await typeNewJoiner();
  tables.joiner_setups_public.push(row({ id: OTHER, full_name: "Ravi Nair" }));
  address.joiner = OTHER;
  await act(async () => shown.rerender(await page()));
  expect(screen.getByRole("complementary")).toHaveAccessibleName(
    "New joiner · Ravi Nair",
  );
  expect(phone()).toHaveValue("");
  cleanup();

  address.joiner = "new";
  const second = await typeNewJoiner();
  address.joiner = "new";
  await act(async () => second.rerender(await page()));
  expect(screen.getByLabelText(/Full name/)).toHaveValue("");
});
