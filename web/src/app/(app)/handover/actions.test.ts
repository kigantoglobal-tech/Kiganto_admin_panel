import { beforeEach, describe, expect, it, vi } from "vitest";
import { handOver } from "./actions";

const requireMe = vi.hoisted(() => vi.fn());
vi.mock("@/lib/auth/require-me", () => ({ requireMe }));
const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ rpc }),
}));
const revalidatePath = vi.hoisted(() => vi.fn());
vi.mock("next/cache", () => ({ revalidatePath }));

const PERSON = "40900000-0000-4000-8000-000000000001";
const TO = "40900000-0000-4000-8000-000000000002";
const MOVES = [{ kind: "task", id: PERSON, to: TO }];
const KINDS = [{ kind: "task", moved: 1, problems: [] }];

beforeEach(() => {
  vi.clearAllMocks();
  requireMe.mockResolvedValue({});
  rpc.mockResolvedValue({ data: { kinds: KINDS }, error: null });
});

describe("handOver", () => {
  it("asks for a session first", async () => {
    requireMe.mockRejectedValue(new Error("redirect"));
    await expect(
      handOver({ person: PERSON, moves: MOVES, check: true }),
    ).rejects.toThrow("redirect");
    expect(rpc).not.toHaveBeenCalled();
  });

  it("a check changes no page, a hand-over refreshes them", async () => {
    expect(
      await handOver({ person: PERSON, moves: MOVES, check: true }),
    ).toEqual({ ok: true, kinds: KINDS });
    expect(rpc).toHaveBeenCalledWith("hand_over", {
      p_person_id: PERSON,
      p_moves: MOVES,
      p_check: true,
      p_before: [],
    });
    expect(revalidatePath).not.toHaveBeenCalled();
    await handOver({ person: PERSON, moves: MOVES, check: false });
    expect(revalidatePath).toHaveBeenCalled();
  });

  it("sends nothing that is not a move", async () => {
    expect(await handOver({ person: PERSON, moves: "all" })).toEqual({
      ok: false,
      error: "Open the page again.",
    });
    expect(
      await handOver({
        person: PERSON,
        moves: Array(101).fill(MOVES[0]),
        check: true,
      }),
    ).toEqual({ ok: false, error: "Hand over at most 100 things at a time." });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("repeats the database's own sentence, never a technical one", async () => {
    rpc.mockResolvedValue({
      data: null,
      error: {
        code: "42501",
        message: "You cannot hand over this person's work",
      },
    });
    expect(
      await handOver({ person: PERSON, moves: MOVES, check: false }),
    ).toEqual({
      ok: false,
      error: "You cannot hand over this person's work.",
    });
    expect(revalidatePath).toHaveBeenCalledTimes(1); // the lists as they are now
    rpc.mockResolvedValue({
      data: null,
      error: { code: "22023", message: "The Team Lead moves it." },
    });
    expect(
      await handOver({ person: PERSON, moves: MOVES, check: true }),
    ).toEqual({ ok: false, error: "The Team Lead moves it." });
    rpc.mockResolvedValue({
      data: null,
      error: { code: "40P01", message: "deadlock detected" },
    });
    const answer = await handOver({
      person: PERSON,
      moves: MOVES,
      check: true,
    });
    expect(JSON.stringify(answer)).not.toMatch(/deadlock/);
  });

  it("a part in between refreshes nothing; a timeout says so", async () => {
    await handOver({ person: PERSON, moves: MOVES, check: false, last: false });
    expect(revalidatePath).not.toHaveBeenCalled();
    rpc.mockResolvedValue({
      data: null,
      error: {
        code: "57014",
        message: "canceling statement due to statement timeout",
      },
    });
    expect(
      await handOver({
        person: PERSON,
        moves: MOVES,
        check: false,
        last: false,
      }),
    ).toMatchObject({ ok: false, slow: true });
    expect(revalidatePath).toHaveBeenCalled();
  });
});
