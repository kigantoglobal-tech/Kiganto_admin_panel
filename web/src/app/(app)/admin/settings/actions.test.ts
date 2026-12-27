// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { meFor } from "@/components/layout/testing";
import { saveSetting } from "./actions";

const requireMe = vi.fn();
vi.mock("@/lib/auth/require-me", () => ({ requireMe: () => requireMe() }));
const revalidatePath = vi.fn();
vi.mock("next/cache", () => ({
  revalidatePath: (path: string) => revalidatePath(path),
}));
type Answer = {
  data: unknown[] | null;
  error: { code: string; message: string } | null;
};
let answers: Answer[];
const calls: unknown[][] = [];
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    from: (table: string) => {
      const chain: Record<string, unknown> = {
        then: (done: (answer: Answer) => unknown) =>
          Promise.resolve(answers.shift() as Answer).then(done),
      };
      for (const name of ["update", "select", "eq"])
        chain[name] = (...args: unknown[]) => (
          calls.push([table, name, ...args]),
          chain
        );
      return chain;
    },
  }),
}));

const INPUT = {
  key: "digest_time",
  value: "08:30",
  seen: "09:00",
  confirmed: false,
};

beforeEach(() => {
  calls.length = 0;
  revalidatePath.mockReset();
  requireMe.mockReset().mockResolvedValue(meFor("founder"));
  answers = [{ data: [{ value: "08:30" }], error: null }];
});

describe("saveSetting", () => {
  it("checks the session first", async () => {
    requireMe.mockRejectedValue(new Error("NEXT_REDIRECT /login"));
    await expect(saveSetting(INPUT)).rejects.toThrow("NEXT_REDIRECT");
    expect(calls).toEqual([]);
  });

  it("writes the value only while the seen one is still there", async () => {
    await expect(saveSetting(INPUT)).resolves.toEqual({
      saved: true,
      stored: { value: '"08:30"' },
    });
    expect(calls).toEqual([
      ["settings", "update", { value: "08:30" }],
      ["settings", "eq", "key", "digest_time"],
      ["settings", "eq", "value", '"09:00"'],
      ["settings", "select", "value"],
    ]);
    expect(revalidatePath).toHaveBeenCalledWith("/admin/settings");
  });

  it("does not write what nothing reads (audit A-10)", async () => {
    for (const key of ["meta_attribution", "internal_brands_in_revenue"])
      await expect(saveSetting({ ...INPUT, key })).resolves.toEqual({
        error: expect.stringMatching(/cannot be changed on this page/),
      });
    expect(calls).toEqual([]);
  });

  it("asks before it saves a time zone", async () => {
    const zone = {
      key: "timezone",
      value: "Europe/London",
      seen: "Asia/Kolkata",
      confirmed: false,
    };
    await expect(saveSetting(zone)).resolves.toEqual({ confirm: true });
    expect(calls).toEqual([]);
    await expect(
      saveSetting({ ...zone, confirmed: true }),
    ).resolves.toMatchObject({ saved: true });
  });

  it("says that someone else was faster", async () => {
    answers = [
      { data: [], error: null },
      { data: [], error: null },
    ];
    await expect(saveSetting(INPUT)).resolves.toMatchObject({ stale: true });
  });

  it("says when the key is not theirs: the value is unchanged, and nothing was written", async () => {
    requireMe.mockResolvedValue(meFor("portal_admin"));
    answers = [
      { data: [], error: null },
      { data: [{ value: "09:00" }], error: null },
    ];
    const state = await saveSetting(INPUT);
    expect(state.error).toContain("You may not change this setting");
    expect(state.stale).toBeUndefined();
  });

  it("passes the database's reason on, and no other message", async () => {
    const fails = (code: string, message: string) => {
      answers = [{ data: null, error: { code, message } }];
      return saveSetting(INPUT);
    };
    await expect(
      fails("22023", "The value must be a time from 00:00 to 23:59."),
    ).resolves.toEqual({
      error: "The value must be a time from 00:00 to 23:59.",
    });
    await expect(
      fails("22023", 'settings.timezone: must be a time zone name such as "x"'),
    ).resolves.toEqual({
      error: "This must be the time zone of a place, such as Asia/Kolkata.",
    });
    const other = await fails("XX000", "relation settings is broken");
    expect(other.error).not.toContain("relation");
  });

  it.each(["team_lead", "employee"] as const)(
    "%s is refused without a write",
    async (role) => {
      requireMe.mockResolvedValue(meFor(role));
      expect((await saveSetting(INPUT)).error).toContain("may not");
      expect(calls).toEqual([]);
    },
  );
});
