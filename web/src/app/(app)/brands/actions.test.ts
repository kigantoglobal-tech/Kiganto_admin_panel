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
      query.single = async () => result;
      query.then = (resolve: (v: unknown) => unknown) =>
        Promise.resolve(result).then(resolve);
      return query;
    },
  }),
}));

const {
  addMember,
  createBrand,
  endMember,
  reviewHealth,
  saveBrand,
  saveContact,
  saveLink,
  saveLinks,
  setContactArchived,
  setLinkArchived,
} = await import("./actions");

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
        form({ brand_id: ID, health, reason: "  ", seen: "" }),
      );
      expect(state.fields?.reason).toBe("Say why the brand is amber or red.");
    }
    expect(rpc).not.toHaveBeenCalled();
  });

  it("needs no reason for green, whose form has no reason field", async () => {
    expect(
      await reviewHealth({}, form({ brand_id: ID, health: "green", seen: "" })),
    ).toMatchObject({ saved: true, stored: { health_reason: null } });
    expect(rpc.mock.calls[0][1]).toMatchObject({ p_reason: null });
  });

  it("saves through review_brand_health, with the review that was shown", async () => {
    result = { data: "v2", error: null };
    const state = await reviewHealth(
      {},
      form({
        brand_id: ID,
        health: "red",
        reason: " Late payments ",
        seen: "",
      }),
    );
    expect(state).toEqual({
      saved: true,
      stored: {
        health: "red",
        health_reason: "Late payments",
        health_updated_at: "v2",
      },
    });
    expect(rpc).toHaveBeenCalledWith("review_brand_health", {
      p_brand_id: ID,
      p_health: "red",
      p_reason: "Late payments",
      p_seen: null,
    });
    expect(requireMe).toHaveBeenCalledTimes(1);
  });

  it("is refused over a review the person was not shown", async () => {
    result = {
      data: null,
      error: {
        code: "22023",
        message: "The health was reviewed after this page was opened",
      },
    };
    const state = await reviewHealth(
      {},
      form({ brand_id: ID, health: "green", seen: "v1" }),
    );
    expect(rpc.mock.calls[0][1]).toMatchObject({ p_seen: "v1" });
    expect(state.stale).toBe(true);
    expect(state.error).toMatch(/^Nothing was changed\./);
  });
});

describe("createBrand", () => {
  const typed = {
    name: " T10 Snacks ",
    account_manager_id: ID,
    kind: "client",
    client_since: "",
    notes: " ",
  };
  it("leaves the address to the database and the health not reviewed", async () => {
    result = { data: { slug: "t10-snacks", name: "T10 Snacks" }, error: null };
    expect(await createBrand({}, form(typed))).toEqual({
      saved: true,
      created: { slug: "t10-snacks", name: "T10 Snacks" },
    });
    expect(writes).toEqual([
      [
        "brands",
        "insert",
        {
          name: "T10 Snacks",
          account_manager_id: ID,
          kind: "client",
          client_since: null,
          notes: null,
          slug: "",
          health: null,
        },
      ],
    ]);
    expect(requireMe).toHaveBeenCalledTimes(1);
  });

  it("asks for a name and an Account Manager, and keeps what was typed", async () => {
    const state = await createBrand(
      {},
      form({ ...typed, name: " ", account_manager_id: "", notes: "Kept" }),
    );
    expect(Object.keys(state.fields ?? {}).sort()).toEqual([
      "account_manager_id",
      "name",
    ]);
    expect(state.values?.notes).toBe("Kept");
    expect(writes).toEqual([]);
  });

  it("passes the database's refusal on in plain words", async () => {
    result = {
      data: null,
      error: {
        code: "22023",
        message: "There is already a brand with this name",
      },
    };
    const state = await createBrand({}, form(typed));
    expect(state.error).toContain("already a brand with this name");
    expect(state.values?.kind).toBe("client");
  });
});

describe("saveBrand", () => {
  const typed = {
    id: ID,
    seen: "2026-03-01T05:00:00.123456+00:00",
    name: "T10 Snacks",
    client_since: "2026-01-05",
    notes: "Read me",
  };
  it("sends the Account Manager only when the form has one, and never a slug", async () => {
    const row = { name: "T10 Snacks", updated_at: "v2" };
    result = { data: [row], error: null };
    expect(await saveBrand({}, form(typed))).toEqual({
      saved: true,
      stored: row,
    });
    expect(writes[0][2]).toEqual({
      name: "T10 Snacks",
      client_since: "2026-01-05",
      notes: "Read me",
    });
    await saveBrand({}, form({ ...typed, account_manager_id: ID, slug: "x" }));
    expect(writes[1][2]).toMatchObject({ account_manager_id: ID });
    expect(writes[1][2]).not.toHaveProperty("slug");
    // How often a review is due, when the form has it.
    await saveBrand({}, form({ ...typed, review_cadence_months: "6" }));
    expect(writes.pop()?.[2]).toMatchObject({ review_cadence_months: 6 });
    for (const months of ["0", "25", "1.5", ""])
      expect(
        await saveBrand({}, form({ ...typed, review_cadence_months: months })),
      ).toMatchObject({
        fields: { review_cadence_months: "Enter whole months, from 1 to 24." },
      });
    // The brand's own status, when the form has it; never one that does not exist.
    await saveBrand({}, form({ ...typed, status: "notice" }));
    expect(writes[2][2]).toMatchObject({ status: "notice" });
    expect(
      await saveBrand({}, form({ ...typed, status: "gone" })),
    ).toMatchObject({
      fields: { status: "Choose a status." },
    });
  });

  it("saves only over the brand the person was shown", async () => {
    result = { data: [], error: null };
    const state = await saveBrand({}, form(typed));
    expect(filters).toContainEqual(["eq", "updated_at", typed.seen]);
    expect(state.error).toMatch(/^Nothing was changed\./);
    expect(state.values?.notes).toBe("Read me");
    expect(state.stale).toBe(true);
  });
});

describe("a stored contact or link", () => {
  it.each([
    ["a contact", saveContact, { name: "Test Contact" }],
    ["a link", saveLink, { kind: "other", url: "https://a.example" }],
  ])(
    "%s is saved only over the version that was shown",
    async (_, save, row) => {
      result = { data: [{ updated_at: "v2" }], error: null };
      const typed = form({ ...row, id: ID, seen: "v1" } as Record<
        string,
        string
      >);
      expect(await save({}, typed)).toMatchObject({
        saved: true,
        stored: { updated_at: "v2" },
      });
      expect(filters).toContainEqual(["eq", "updated_at", "v1"]);
      result = { data: [], error: null };
      expect(await save({}, typed)).toMatchObject({ stale: true });
    },
  );
});

describe("archiving", () => {
  beforeEach(() => {
    result = { data: null, error: null };
  });
  it("sends the successor and the confirmation of a contact", async () => {
    expect(
      await setContactArchived(
        {},
        form({ id: ID, archived: "true", next_primary: ID }),
      ),
    ).toEqual({ saved: true });
    await setContactArchived(
      {},
      form({ id: ID, archived: "true", leave_none: "on" }),
    );
    await setContactArchived({}, form({ id: ID, archived: "false" }));
    expect(rpc.mock.calls.map((c) => c[1])).toEqual([
      {
        p_contact_id: ID,
        p_archived: true,
        p_next_primary_id: ID,
        p_leave_none: false,
      },
      {
        p_contact_id: ID,
        p_archived: true,
        p_next_primary_id: null,
        p_leave_none: true,
      },
      {
        p_contact_id: ID,
        p_archived: false,
        p_next_primary_id: null,
        p_leave_none: false,
      },
    ]);
  });

  it("asks who takes over when the choice was left empty", async () => {
    const state = await setContactArchived(
      {},
      form({ id: ID, archived: "true", next_primary: "" }),
    );
    expect(state.fields?.next_primary).toBe("Choose from the list.");
    expect(rpc).not.toHaveBeenCalled();
  });

  it("archives a link and brings it back, and never writes the table", async () => {
    await setLinkArchived({}, form({ id: ID, archived: "true" }));
    await setLinkArchived({}, form({ id: ID, archived: "false" }));
    expect(rpc.mock.calls).toEqual([
      ["set_brand_link_archived", { p_link_id: ID, p_archived: true }],
      ["set_brand_link_archived", { p_link_id: ID, p_archived: false }],
    ]);
    expect(writes).toEqual([]);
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

describe("saveLinks, the form with every platform", () => {
  const LINK = "c0000000-0000-4000-8000-000000000001";
  const PRESS = "d0000000-0000-4000-8000-0000000000aa";
  const filled = {
    brand_id: ID,
    "id-instagram": LINK,
    "seen-instagram": "v1",
    "was-instagram": "https://instagram.example/old",
    "url-instagram": "https://instagram.example/old",
    "url-linkedin": "",
  };

  it("sends nothing for what was not changed", async () => {
    expect(await saveLinks({}, form(filled))).toMatchObject({ saved: true });
    expect(writes).toEqual([]);
  });

  it("checks every address first, and never empties one", async () => {
    const state = await saveLinks(
      {},
      form({
        ...filled,
        "url-instagram": "",
        "url-linkedin": "http://linkedin.example",
        "url-google_ads": "https://ads.example",
      }),
    );
    expect(Object.keys(state.fields ?? {}).sort()).toEqual([
      "url-instagram",
      "url-linkedin",
    ]);
    expect(state.fields?.["url-instagram"]).toContain("Archive the link");
    expect(writes).toEqual([]);
  });

  it("changes a link only over the one that was shown, and hands back what it saved", async () => {
    result = {
      data: [
        { id: LINK, url: "https://instagram.example/new", updated_at: "v2" },
      ],
      error: null,
    };
    const state = await saveLinks(
      {},
      form({ ...filled, "url-instagram": "https://instagram.example/new" }),
    );
    expect(writes).toEqual([
      ["brand_links", "update", { url: "https://instagram.example/new" }],
    ]);
    expect(filters).toContainEqual(["eq", "updated_at", "v1"]);
    expect(state).toMatchObject({
      saved: true,
      stored: { links: { instagram: { id: LINK, updated_at: "v2" } } },
    });
  });

  it("adds nothing when a change was refused as out of date", async () => {
    result = { data: [], error: null };
    const state = await saveLinks(
      {},
      form({
        ...filled,
        "url-instagram": "https://instagram.example/new",
        "url-linkedin": "https://linkedin.example/x",
      }),
    );
    expect(state).toMatchObject({ stale: true });
    expect(writes.map(([, kind]) => kind)).toEqual(["update"]);
  });

  it("adds new ones in one go, each with an id of its own for a second press", async () => {
    result = {
      data: [
        {
          id: "n1",
          kind: "linkedin",
          url: "https://l.example",
          updated_at: "v1",
        },
      ],
      error: null,
    };
    const typed = {
      ...filled,
      once_id: PRESS,
      "url-linkedin": "https://l.example",
      "url-website": "https://w.example",
    };
    await saveLinks({}, form(typed));
    await saveLinks({}, form(typed));
    const [first, second] = writes.map(
      ([, , rows]) => rows as unknown as Record<string, string>[],
    );
    expect(first.map((row) => row.kind)).toEqual(["linkedin", "website"]);
    expect(new Set(first.map((row) => row.id)).size).toBe(2);
    expect(second.map((row) => row.id)).toEqual(first.map((row) => row.id));
    expect(first.every((row) => row.brand_id === ID)).toBe(true);
  });
});
