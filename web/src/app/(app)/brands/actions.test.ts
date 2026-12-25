import { beforeEach, describe, expect, it, vi } from "vitest";

const requireMe = vi.fn(async () => ({}));
vi.mock("@/lib/auth/require-me", () => ({ requireMe: () => requireMe() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

let result: { data: unknown; error: unknown };
let before: unknown;
const rpc = vi.fn();
const filters: unknown[][] = [];
const writes: [string, string, Record<string, unknown>][] = [];
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    rpc: async (...args: unknown[]) => {
      rpc(...args);
      return result;
    },
    from: (table: string) => {
      const query: Record<string, unknown> = {};
      for (const step of ["select", "eq", "is"])
        query[step] = (...args: unknown[]) => {
          filters.push([step, ...args]);
          return query;
        };
      for (const kind of ["insert", "update"])
        query[kind] = (row: Record<string, unknown>) => {
          writes.push([table, kind, row]);
          return query;
        };
      query.maybeSingle = async () => ({ data: before, error: null });
      query.then = (resolve: (v: unknown) => unknown) =>
        Promise.resolve(result).then(resolve);
      return query;
    },
  }),
}));

const { addMember, endMember, reviewHealth, saveContact, saveLink } =
  await import("./actions");

const ID = "b0000000-0000-4000-8000-000000000001";
const form = (values: Record<string, string>) => {
  const data = new FormData();
  for (const [k, v] of Object.entries(values)) data.set(k, v);
  return data;
};

beforeEach(() => {
  result = { data: [{ id: ID }], error: null };
  before = null;
  rpc.mockClear();
  requireMe.mockClear();
  writes.length = 0;
  filters.length = 0;
});

describe("reviewHealth", () => {
  it("asks for a reason for amber and red, and sends nothing without one", async () => {
    for (const health of ["amber", "red"]) {
      const state = await reviewHealth(
        {},
        form({ brand_id: ID, health, reason: "  " }),
      );
      expect(state.fields?.reason).toBe("Say why the brand is amber or red.");
    }
    expect(rpc).not.toHaveBeenCalled();
  });

  it("needs no reason for green, whose form has no reason field", async () => {
    expect(
      await reviewHealth({}, form({ brand_id: ID, health: "green" })),
    ).toEqual({ saved: true });
    expect(rpc.mock.calls[0][1]).toMatchObject({ p_reason: null });
  });

  it("saves through set_brand_health", async () => {
    const state = await reviewHealth(
      {},
      form({ brand_id: ID, health: "red", reason: " Late payments " }),
    );
    expect(state).toEqual({ saved: true });
    expect(rpc).toHaveBeenCalledWith("set_brand_health", {
      p_brand_id: ID,
      p_health: "red",
      p_reason: "Late payments",
    });
    expect(requireMe).toHaveBeenCalledTimes(1);
  });
});

describe("saveContact", () => {
  it("stamps WhatsApp consent when it is given, and keeps the first day", async () => {
    await saveContact(
      {},
      form({ brand_id: ID, name: "Test Contact", whatsapp_opt_in: "on" }),
    );
    expect(writes[0][2].whatsapp_opt_in_at).toEqual(expect.any(String));
    before = {
      whatsapp_opt_in: true,
      whatsapp_opt_in_at: "2026-01-01T00:00:00Z",
    };
    await saveContact(
      {},
      form({ id: ID, name: "Test Contact", whatsapp_opt_in: "on" }),
    );
    expect(writes[1][2].whatsapp_opt_in_at).toBe("2026-01-01T00:00:00Z");
    await saveContact({}, form({ id: ID, name: "Test Contact" }));
    expect(writes[2][2]).toMatchObject({
      whatsapp_opt_in: false,
      whatsapp_opt_in_at: null,
    });
  });

  it("keeps what was typed when it is refused", async () => {
    const state = await saveContact(
      {},
      form({ brand_id: ID, name: "Test Contact", email: "nope" }),
    );
    expect(state.fields?.email).toBe("Enter a full email address.");
    expect(state.values?.name).toBe("Test Contact");
    expect(writes).toEqual([]);
  });
});

describe("members and links", () => {
  it("adds a person for their own department", async () => {
    before = { department_id: "d1" };
    await addMember(
      {},
      form({
        brand_id: ID,
        person_id: ID,
        role_on_brand: "executor",
        from_date: "2026-03-01",
      }),
    );
    expect(writes[0]).toEqual([
      "brand_members",
      "insert",
      expect.objectContaining({ department_id: "d1" }),
    ]);
  });

  it("ends a membership with a date, never a delete", async () => {
    await endMember({}, form({ id: ID, to_date: "2026-03-01" }));
    expect(writes[0]).toEqual([
      "brand_members",
      "update",
      { to_date: "2026-03-01" },
    ]);
  });

  it("corrects a last day only while it is still the one shown", async () => {
    await endMember({}, form({ id: ID, to_date: "2026-03-01" }));
    expect(filters).toContainEqual(["is", "to_date", null]);
    filters.length = 0;
    await endMember(
      {},
      form({ id: ID, to_date: "2026-03-01", ended: "2026-02-01" }),
    );
    expect(writes[1][2]).toEqual({ to_date: "2026-03-01" });
    expect(filters).toContainEqual(["eq", "to_date", "2026-02-01"]);
    expect(filters.map((f) => f[0])).not.toContain("is");
  });

  it("says so when the database let nothing through", async () => {
    result = { data: [], error: null };
    const state = await endMember({}, form({ id: ID, to_date: "2026-03-01" }));
    expect(state.error).toMatch(/^Nothing was changed\./);
  });

  it("refuses a link that is not https or carries sign-in details", async () => {
    for (const url of ["http://a.example", "https://me:pw@a.example"]) {
      const state = await saveLink(
        {},
        form({ brand_id: ID, kind: "other", url }),
      );
      expect(state.fields?.url).toContain("https address");
    }
    expect(writes).toEqual([]);
  });
});
