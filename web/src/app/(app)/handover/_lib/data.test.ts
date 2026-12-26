import { beforeEach, describe, expect, it, vi } from "vitest";
import { loadReceivers } from "./data";

vi.mock("@/lib/auth/require-me", () => ({ requireMe: vi.fn() }));
const db = vi.hoisted(() => ({ from: vi.fn(), rpc: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => db }));

const PEOPLE = [
  {
    id: "r",
    full_name: "Ravi Test",
    display_name: "Ravi T.",
    role: "team_lead",
  },
  { id: "m", full_name: "Meera Test", display_name: null, role: "employee" },
];

beforeEach(() => {
  vi.clearAllMocks();
  const chain: Record<string, unknown> = {
    then: (done: (r: unknown) => unknown) =>
      done({ data: PEOPLE, error: null }),
  };
  for (const name of ["select", "neq", "or", "order", "limit"])
    chain[name] = () => chain;
  db.from.mockReturnValue(chain);
});

describe("loadReceivers", () => {
  it("says until when somebody is on leave, as far as the reader may know", async () => {
    db.rpc.mockResolvedValue({
      data: [
        { person_id: "r", to_date: "2055-01-10" },
        { person_id: "r", to_date: "2055-01-31" },
      ],
      error: null,
    });
    expect(await loadReceivers("x")).toEqual([
      { id: "r", name: "Ravi T.", role: "team_lead", awayUntil: "2055-01-31" },
      { id: "m", name: "Meera Test", role: "employee", awayUntil: null },
    ]);
    expect(db.rpc).toHaveBeenCalledWith("team_away", expect.anything());
  });

  it("a read that failed is not nobody on leave", async () => {
    db.rpc.mockResolvedValue({ data: null, error: { message: "x" } });
    expect(await loadReceivers("x")).toBeNull();
  });
});
