import { describe, expect, it, vi } from "vitest";
import type { Move } from "./model";
import { howFar, inParts, movableOf, type Send } from "./parts";

const task = (n: number): Move => ({ kind: "task", id: `t${n}`, to: "x" });
const tasks = (n: number) => Array.from({ length: n }, (_, i) => task(i));
const lead: Move = { kind: "department", id: "d", to: "x" };
/** Each record takes `ms`; more than 8 seconds is stopped by the clock. */
function slowBy(ms: number) {
  let time = 0;
  const sizes: number[] = [];
  const send = vi.fn<Send>(async ({ moves }) => {
    sizes.push(moves.length);
    time += Math.min(8000, ms * moves.length);
    if (ms * moves.length > 8000)
      return { ok: false, slow: true, error: "slow" };
    return {
      ok: true,
      kinds: [...new Set(moves.map((m) => m.kind))].map((kind) => ({
        kind,
        moved: moves.filter((m) => m.kind === kind).length,
        problems: [],
      })),
    };
  });
  return { send, sizes, now: () => time };
}

describe("a hand-over in parts", () => {
  it.each([5, 39, 100])(
    "at %i ms a record no part after the first takes 3 seconds",
    async (ms) => {
      const { send, sizes, now } = slowBy(ms);
      const seen: number[] = [];
      const done = await inParts(
        tasks(300),
        false,
        send,
        (n) => seen.push(n),
        now,
      );
      expect(done.done).toHaveLength(300);
      expect(done.kinds).toEqual([{ kind: "task", moved: 300, problems: [] }]);
      expect(sizes.reduce((a, b) => a + b, 0)).toBe(300);
      expect(Math.max(...sizes) * ms).toBeLessThan(3000);
      expect(seen[0]).toBe(0);
      expect(send.mock.calls.filter(([p]) => p.last)).toHaveLength(1);
    },
  );

  it("a part the clock stopped is sent again, smaller", async () => {
    const { send, sizes, now } = slowBy(700);
    const done = await inParts(tasks(30), false, send, () => {}, now);
    expect(sizes.slice(0, 3)).toEqual([25, 12, 6]);
    expect(done.done).toHaveLength(30);
    expect(done.error).toBeUndefined();
  });

  it("a lost connection stops it, without a guess about the last part", async () => {
    let calls = 0;
    const done = await inParts(
      tasks(60),
      false,
      async ({ moves }) => {
        if (++calls > 1) throw new Error("network");
        return {
          ok: true,
          kinds: [{ kind: "task", moved: moves.length, problems: [] }],
        };
      },
      () => {},
    );
    expect(done.done).toHaveLength(25);
    expect(done.error).toMatch(/may or may not have gone/);
  });

  it("a check of a later part knows what earlier parts changed", async () => {
    const { send, now } = slowBy(100);
    await inParts([lead, ...tasks(40)], true, send, () => {}, now);
    expect(send.mock.calls[0]![0].before).toEqual([]);
    expect(send.mock.calls[1]![0].before).toEqual([lead]);
    send.mockClear();
    await inParts([lead, ...tasks(40)], false, send, () => {}, now);
    expect(send.mock.calls.every(([p]) => p.before.length === 0)).toBe(true);
  });

  it("after a check a kind with one problem stays as a whole, whichever part found it", async () => {
    const all = [lead, ...tasks(40)];
    const done = await inParts(
      all,
      true,
      async ({ moves }) => ({
        ok: true,
        kinds: [...new Set(moves.map((m) => m.kind))].map((kind) =>
          moves.some((m) => m.id === "t39") && kind === "task"
            ? { kind, moved: 0, problems: [{ id: "t39", why: "No" }] }
            : {
                kind,
                moved: moves.filter((m) => m.kind === kind).length,
                problems: [],
              },
        ),
      }),
      () => {},
    );
    expect(done.kinds.find((k) => k.kind === "task")).toMatchObject({
      moved: 0,
    });
    expect(movableOf(all, done.kinds)).toEqual([lead]);
  });

  it("says how far it came", () => {
    const words = [{ kind: "task", one: "task", many: "tasks" }];
    expect(howFar([task(1)], 3, words)).toBe(
      "1 of 3 were handed over: 1 task. The others are where they were.",
    );
    expect(howFar([], 3, words)).toBe("None of the 3 was handed over.");
  });
});
