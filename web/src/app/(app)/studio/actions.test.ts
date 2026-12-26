import { beforeEach, describe, expect, it, vi } from "vitest";

const me = { role: "team_lead", person: { id: "p1" } };
vi.mock("@/lib/auth/require-me", () => ({ requireMe: async () => me }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));

let found: unknown;
let allowed: unknown;
let rpcError: unknown = null;
let refused: unknown = null;
const inserts: Record<string, unknown>[] = [];
const updates: Record<string, unknown>[] = [];
const orders: unknown[][] = [];
const rpc = vi.fn();
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    rpc: async (...args: unknown[]) => {
      rpc(...args);
      return { data: allowed, error: rpcError };
    },
    from: () => {
      const query: Record<string, unknown> = {};
      for (const step of ["select", "eq", "limit", "or"])
        query[step] = () => query;
      query.order = (...args: unknown[]) => {
        orders.push(args);
        return query;
      };
      query.update = (row: Record<string, unknown>) => {
        updates.push(row);
        return query;
      };
      query.then = (resolve: (v: unknown) => unknown) =>
        Promise.resolve({ data: [{ id: "x" }], error: null }).then(resolve);
      query.maybeSingle = async () => ({ data: found, error: null });
      query.insert = async (row: Record<string, unknown>) => {
        inserts.push(row);
        return { error: refused };
      };
      return query;
    },
  }),
}));

const { recordReview, saveBrief, saveChecks, saveFiles, savePlan } =
  await import("./actions");
const { canFile, loadBoard, loadRights } = await import("./_lib/data");

const ID = "e2e58000-0000-4000-8000-000000000001";
const form = (values: Record<string, string>) => {
  const data = new FormData();
  for (const [name, value] of Object.entries(values)) data.set(name, value);
  return data;
};

beforeEach(() => {
  inserts.length = 0;
  updates.length = 0;
  orders.length = 0;
  rpcError = null;
  refused = null;
  rpc.mockClear();
  me.role = "team_lead";
});

const LINK = "https://drive.example/a";

describe("recordReview", () => {
  const seen = JSON.stringify({ client: false, asset_url: LINK });

  it("sends an approval with the files the person had on the page (S-3)", async () => {
    const approve = { id: ID, decision: "approved", seen };
    expect(await recordReview({}, form(approve))).toEqual({ saved: true });
    expect(inserts).toEqual([
      {
        decision: "approved",
        note: null,
        score: null,
        record_type: "studio_item",
        record_id: ID,
        reviewer_id: "p1",
        files_url: LINK,
      },
    ]);
    refused = {
      code: "22023",
      message:
        "reviews: the final files are not the ones you saw; look at them before approving",
    };
    const answer = await recordReview({}, form(approve));
    expect(answer.error).toMatch(/files changed after you opened this page/);
    expect(answer.values?.decision).toBe("approved");
  });

  it("names no files with a request for changes, or when the page did not say", async () => {
    await recordReview(
      {},
      form({ id: ID, decision: "changes_requested", note: "Crop", seen }),
    );
    await recordReview({}, form({ id: ID, decision: "approved", seen: "{" }));
    expect(inserts.map((row) => row.files_url)).toEqual([null, null]);
  });
});

describe("a save sends only what the person changed (Q-1, Q-2)", () => {
  const A = "a0000000-0000-4000-8000-000000000009";
  const plan = {
    type: "photo",
    category_id: null,
    owner_id: A,
    sow_item_id: null,
    shoot_date: null,
    location: null,
    due_on: "2027-03-01",
  };

  it("leaves the owner alone when only the due date changed", async () => {
    const sent = {
      id: ID,
      seen: JSON.stringify(plan),
      type: "photo",
      category_id: "",
      owner_id: A,
      sow_item_id: "",
      shoot_date: "",
      location: "",
      due_on: "2027-03-05",
    };
    expect(await savePlan({}, form(sent))).toEqual({ saved: true });
    expect(updates).toEqual([{ due_on: "2027-03-05" }]);
    expect(await savePlan({}, form({ ...sent, due_on: "2027-03-01" }))).toEqual(
      { saved: true },
    );
    expect(updates).toHaveLength(1);
  });

  it("does the same for the brief and the files link", async () => {
    await saveBrief(
      {},
      form({
        id: ID,
        seen: JSON.stringify({
          title: "Shoot",
          shot_list_url: LINK,
          brief_ready: false,
        }),
        title: "Shoot",
        shot_list_url: LINK,
        confirm: "1",
        brief_ready: "on",
      }),
    );
    await saveFiles(
      {},
      form({
        id: ID,
        seen: JSON.stringify({ asset_url: LINK }),
        asset_url: LINK,
      }),
    );
    expect(updates).toEqual([{ brief_ready: true }]);
  });

  it("sends the files check once, with the link it is for (S-3)", async () => {
    const checks = (handover_ok: boolean) => ({
      id: ID,
      seen: JSON.stringify({
        delivered_on: "2027-03-01",
        asset_url: LINK,
        handover_ok,
        rework: false,
        rework_reason: null,
      }),
      delivered: "1",
      checks_files: "1",
      handover_ok: "on",
    });
    await saveChecks(
      {},
      form({ ...checks(false), delivered_on: "2027-03-01" }),
    );
    await saveChecks({}, form({ ...checks(true), delivered_on: "2027-02-28" }));
    expect(updates).toEqual([
      { handover_ok: true, handover_files_url: LINK },
      { delivered_on: "2027-02-28" },
    ]);
  });
});

describe("loaders", () => {
  it("says when the rights could not be checked (Q-6)", async () => {
    allowed = true;
    const item = { id: ID, brand_id: "b1" };
    expect(await loadRights(item)).toEqual({
      write: true,
      review: true,
      clientAnswer: true,
    });
    rpcError = { message: "timeout" };
    expect(await loadRights(item)).toBeNull();
  });

  it("asks for open work before old deliveries (Q-7)", async () => {
    await loadBoard(
      {
        brand: null,
        category: null,
        type: null,
        owner: null,
        stage: null,
        late: false,
      },
      "2027-03-01",
    );
    expect(orders[0]).toEqual([
      "delivered_on",
      { ascending: false, nullsFirst: true },
    ]);
  });
});

describe("canFile", () => {
  it("asks the database for the Business Head and the Founder (P2-T11)", async () => {
    found = { id: "b1" };
    for (const role of ["business_head", "founder"]) {
      me.role = role;
      for (const answer of [false, true]) {
        allowed = answer;
        expect(await canFile()).toBe(answer);
      }
    }
    expect(rpc).toHaveBeenCalledWith("can_edit_brand_work", {
      p_brand_id: "b1",
      p_department_code: "studio",
    });
  });

  it("goes by role for the others", async () => {
    for (const [role, files] of [
      ["team_lead", true],
      ["account_manager", false],
      ["sales_head", false],
    ] as const) {
      me.role = role;
      expect(await canFile()).toBe(files);
    }
    expect(rpc).not.toHaveBeenCalled();
  });
});
