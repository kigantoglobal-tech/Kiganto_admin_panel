import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  addPlatform,
  linkDealBrand,
  saveChecklistItem,
  savePlatformAccess,
  tickChecklistItem,
} from "./Onboarding.actions";

const requireMe = vi.fn();
vi.mock("@/lib/auth/require-me", () => ({ requireMe: () => requireMe() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
const calls: { table?: string; op: string; args: unknown[] }[] = [];
let answer: { data: unknown[] | null; error: object | null };
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    from: (table: string) => {
      const chain: Record<string, unknown> = {
        then: (done: (value: unknown) => unknown) => done(answer),
      };
      for (const op of ["update", "insert", "eq", "select"])
        chain[op] = (...args: unknown[]) => {
          calls.push({ table, op, args });
          return chain;
        };
      return chain;
    },
    rpc: async (name: string, args: unknown) => {
      calls.push({ op: name, args: [args] });
      return answer;
    },
  }),
}));

const ID = "11111111-1111-4111-8111-111111111111";
const form = (values: Record<string, string>) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
};
const ITEM = {
  id: ID,
  seen: "v1",
  status: "done",
  na_reason: "",
  owner_id: "",
  due_on: "",
};

beforeEach(() => {
  calls.length = 0;
  answer = { data: [{ updated_at: "v2" }], error: null };
  requireMe.mockReset();
});

describe("a checklist item", () => {
  it("is saved only over the version that was shown, and hands back the new one", async () => {
    const state = await saveChecklistItem({}, form(ITEM));
    expect(state).toMatchObject({ saved: true, stored: { updated_at: "v2" } });
    expect(requireMe).toHaveBeenCalledOnce();
    expect(calls.filter((call) => call.op === "eq").map((c) => c.args)).toEqual(
      [
        ["id", ID],
        ["updated_at", "v1"],
      ],
    );
  });

  it("needs a reason for not applicable, and drops one that no longer counts", async () => {
    const refused = await saveChecklistItem(
      {},
      form({ ...ITEM, status: "not_applicable", na_reason: "  " }),
    );
    expect(refused.fields?.na_reason).toBe(
      "Say why this item is not applicable.",
    );
    expect(refused.values?.status).toBe("not_applicable");
    expect(calls).toHaveLength(0);
    await saveChecklistItem({}, form({ ...ITEM, na_reason: "Old reason" }));
    expect(calls.find((call) => call.op === "update")?.args[0]).toEqual({
      status: "done",
      na_reason: null,
      owner_id: null,
      due_on: null,
    });
  });

  it("says when nothing was saved, and shows the database's own sentence", async () => {
    answer = { data: [], error: null };
    expect(await saveChecklistItem({}, form(ITEM))).toMatchObject({
      stale: true,
      error: expect.stringContaining("Nothing was changed."),
    });
    expect(await tickChecklistItem(ID, "v1")).toMatchObject({ ok: false });
    answer = {
      data: null,
      error: {
        code: "P0001",
        message: "The panel checks this item itself. There is no SOW yet.",
      },
    };
    expect((await saveChecklistItem({}, form(ITEM))).error).toBe(
      "The panel checks this item itself. There is no SOW yet.",
    );
    expect(await tickChecklistItem(ID, "v1")).toEqual({
      ok: false,
      error: "The panel checks this item itself. There is no SOW yet.",
    });
  });
});

describe("platform access", () => {
  it("sends no stamp and nothing else than the status and the reason", async () => {
    await savePlatformAccess(
      {},
      form({
        id: ID,
        seen: "v1",
        status: "connected",
        not_needed_reason: "x",
        password: "never",
        connected_by: ID,
      }),
    );
    expect(calls.find((call) => call.op === "update")?.args[0]).toEqual({
      status: "connected",
      not_needed_reason: null,
    });
  });

  it("asks why a platform is not needed, and adds only known ones", async () => {
    expect(
      (
        await savePlatformAccess(
          {},
          form({ id: ID, seen: "v1", status: "not_needed" }),
        )
      ).fields?.not_needed_reason,
    ).toBe("Say why this platform is not needed.");
    expect(
      (await addPlatform({}, form({ brand_id: ID, platform: "tiktok" }))).fields
        ?.platform,
    ).toBe("Choose a platform.");
    expect(calls).toHaveLength(0);
    answer = { data: null, error: { code: "23505" } };
    expect(
      (await addPlatform({}, form({ brand_id: ID, platform: "youtube" })))
        .error,
    ).toContain("already on the list");
  });
});

describe("the brand of a deal", () => {
  it("is linked or taken off over the one that was shown", async () => {
    await linkDealBrand({}, form({ deal_id: ID, brand_id: "", seen: ID }));
    expect(calls[0]).toEqual({
      op: "link_deal_brand",
      args: [{ p_opportunity_id: ID, p_brand_id: null, p_seen: ID }],
    });
    answer = {
      data: null,
      error: {
        code: "P0001",
        details: "stale_brand",
        message: "Someone else changed the brand of this deal meanwhile.",
      },
    };
    expect(
      await linkDealBrand({}, form({ deal_id: ID, brand_id: ID, seen: "" })),
    ).toMatchObject({ stale: true, values: { brand_id: ID } });
  });
});
