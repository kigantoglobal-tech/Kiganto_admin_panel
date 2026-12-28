import { describe, expect, it, vi } from "vitest";
import { meFor } from "@/components/layout/testing";
import {
  changePct,
  googleChannel,
  loadOwnRow,
  reachOf,
  socialChannel,
} from "./ChannelsData";

const answers: Record<string, object> = {};
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    from: (table: string) => {
      const query: Record<string, unknown> = {};
      for (const step of ["select", "eq", "is", "in", "limit", "gte"])
        query[step] = () => query;
      query.then = (resolve: (v: unknown) => unknown) =>
        Promise.resolve(answers[table] ?? { data: [], error: null }).then(
          resolve,
        );
      return query;
    },
  }),
}));
vi.mock("@/lib/auth/require-me", () => ({ requireMe: vi.fn() }));

const days = (from: number, count: number, reach: number | null) =>
  Array.from({ length: count }, (_, i) => ({
    date: new Date(Date.UTC(2026, 9, from + i)).toISOString().slice(0, 10),
    reach,
  }));
const INSTAGRAM = {
  platform: "instagram" as const,
  name: "Instagram",
  links: [],
};
const account = (over: object = {}) => ({
  platform: "instagram" as const,
  connection_status: "connected" as const,
  days: days(1, 28, 100),
  ...over,
});

describe("the reach of 28 days", () => {
  it("ends on the last day read, and compares with the 28 before", () => {
    expect(
      reachOf([...days(1, 28, 100), ...days(29, 28, 50), ...days(57, 2, null)]),
    ).toEqual({ to: "2026-11-25", now: 1400, before: 2800 });
    expect(changePct(1400, 2800)).toBe(-50);
  });

  it("compares with nothing when too few days are known before", () => {
    expect(reachOf([...days(20, 9, 100), ...days(29, 28, 50)])?.before).toBe(
      null,
    );
    expect(changePct(5, null)).toBeNull();
    expect(changePct(5, 0)).toBeNull();
    expect(reachOf(days(1, 5, null))).toBeNull();
  });
});

describe("a channel says why it has no number (G-10)", () => {
  it("tells not shown, not loaded, not used and not read apart", () => {
    const state = (accounts: Parameters<typeof socialChannel>[1]) => {
      const channel = socialChannel(INSTAGRAM, accounts, null);
      expect(channel.value).toBeNull();
      return `${channel.state}: ${channel.text}`;
    };
    expect(state(null)).toMatch(/^Not shown to you/);
    expect(state("error")).toMatch(/^Not loaded/);
    expect(state([])).toMatch(/^Not used/);
    expect(state([account({ days: [] })])).toBe(
      "Connected: No numbers read yet.",
    );
    expect(state([account({ platform: "facebook" })])).toMatch(/^Not used/);
  });

  it("adds the accounts of a platform up and says which are missing", () => {
    const channel = socialChannel(
      INSTAGRAM,
      [account(), account({ days: [], connection_status: "token_expired" })],
      null,
    );
    expect(channel).toMatchObject({ value: 2800, tone: "attention" });
    expect(channel.text).toContain("1 account not read yet");
  });

  it("has the clicks of Google search, or why not", () => {
    expect(googleChannel("hidden", null).state).toBe("Not shown to you");
    expect(googleChannel(null, null).state).toBe("Not loaded");
    expect(googleChannel([], null).state).toBe("Not used");
    const site = (numbers: object | null) => ({ numbers }) as never;
    expect(googleChannel([site(null)], null).state).toBe("Not read yet");
    expect(
      googleChannel(
        [site({ clicks: 120, clicks_before: 100, search_to: "2026-12-20" })],
        null,
      ),
    ).toMatchObject({ value: 120, change: 20 });
  });
});

describe("the brand's own posts a week", () => {
  it("are not known without an account and a post, and 0 only when the panel follows the brand", async () => {
    const posts = async (count: number, accounts: object[]) => {
      answers.content_items = { count, error: null };
      answers.social_accounts = { data: accounts, error: null };
      return (await loadOwnRow(meFor("team_lead"), { id: "b" })).posts;
    };
    expect(await posts(0, [])).toBeNull();
    expect(await posts(0, [{ platform: "instagram" }])).toBe(0);
    expect(await posts(6, [])).toBe(1.5);
  });
});
