import { beforeEach, describe, expect, it, vi } from "vitest";
import { meFor } from "@/components/layout/testing";
import {
  cancelJoiner,
  createJoiner,
  loadJoinerPrivateStatus,
  saveJoinerDraft,
  saveJoinerPrivate,
} from "./JoinerSetupPanel.actions";
import { emptyForm } from "./JoinerSetupPanel.schema";

const requireMe = vi.fn();
vi.mock("@/lib/auth/require-me", () => ({ requireMe: () => requireMe() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

// A stand-in for the client: records every call, answers `result`.
const calls: [string, ...unknown[]][] = [];
type Answer = {
  data: unknown;
  error: { code: string; message: string } | null;
};
let result: Answer;
/** Answers of the writes one after another, before `result` is used. */
let writes: Answer[];
/** What joiner_setups_public and people say now. */
let now: Record<string, unknown> | null;
const CHANGER = { full_name: "Isha Test", display_name: "Isha T." };
function reader(table: string) {
  const chain: Record<string, unknown> = {
    maybeSingle: async () => ({
      data: table === "people" ? CHANGER : now,
      error: null,
    }),
  };
  for (const name of ["select", "eq"]) chain[name] = () => chain;
  return chain;
}
function builder() {
  const chain: Record<string, (...args: unknown[]) => unknown> = {};
  for (const name of ["insert", "update", "eq"]) {
    chain[name] = (...args: unknown[]) => {
      calls.push([name, ...args]);
      return chain;
    };
  }
  chain.select = (...args: unknown[]) => {
    calls.push(["select", ...args]);
    return Promise.resolve(writes.shift() ?? result);
  };
  return chain;
}
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    from: (table: string) => {
      if (table !== "joiner_setups") return reader(table);
      calls.push(["from", table]);
      return builder();
    },
    rpc: (name: string, args: unknown) => {
      calls.push(["rpc", name, args]);
      return Promise.resolve(result);
    },
  }),
}));

const ID = "f9100000-0000-4000-8000-000000000001";
const FORM = {
  ...emptyForm(),
  work_email: "new.lead@kigantoglobal.test",
  full_name: "New Lead",
};

const V1 = "2026-12-24T05:00:00.123456+00:00";
const V2 = "2026-12-24T06:00:00.654321+00:00";
const NONE: Answer = { data: [], error: null };
const ME = meFor("hr", "hr").person.id;

beforeEach(() => {
  calls.length = 0;
  writes = [];
  now = null;
  requireMe.mockReset();
  requireMe.mockResolvedValue(meFor("hr", "hr"));
  result = {
    data: [{ id: ID, checks: null, updated_at: "2026-12-24T05:00:00Z" }],
    error: null,
  };
});

describe("saveJoinerDraft (security M1)", () => {
  const DUPLICATE: Answer = {
    data: null,
    error: {
      code: "23505",
      message:
        'duplicate key value violates unique constraint "joiner_setups_pkey"',
    },
  };
  it("goes on in the sheet of a first save whose answer was lost, unless somebody else changed it since", async () => {
    writes = [DUPLICATE];
    now = { status: "draft", updated_at: V1, updated_by: ME };
    const save = () => saveJoinerDraft({ step: 1, form: FORM, new_id: ID });
    expect(await save()).toMatchObject({ ok: true, id: ID });
    expect(calls.find(([name]) => name === "insert")?.[1]).toMatchObject({
      id: ID,
    });
    expect(calls.filter(([name]) => name === "update")).toHaveLength(1);
    expect(calls).toContainEqual(["eq", "id", ID]);
    expect(calls).toContainEqual(["eq", "updated_at", V1]);

    calls.length = 0;
    writes = [DUPLICATE];
    now = { status: "draft", updated_at: V2, updated_by: "someone" };
    expect(await save()).toMatchObject({ ok: false, conflict: true });
    expect(calls.filter(([name]) => name === "update")).toEqual([]);
  });

  it("compares the version in the update itself, and gives back the new one", async () => {
    result = { data: [{ id: ID, checks: null, updated_at: V2 }], error: null };
    await expect(
      saveJoinerDraft({ id: ID, seen: V1, step: 1, form: FORM }),
    ).resolves.toMatchObject({ ok: true, savedAt: V2 });
    expect(calls.map(([name]) => name)).toEqual([
      "from",
      "update",
      "eq",
      "eq",
      "select",
    ]);
    expect(calls).toContainEqual(["eq", "updated_at", V1]);
    // A save that names no version writes nothing.
    calls.length = 0;
    expect(
      await saveJoinerDraft({ id: ID, step: 1, form: FORM }),
    ).toMatchObject({ ok: false });
    expect(calls).toEqual([]);
  });

  it("overwrites nothing and says who changed it and when", async () => {
    result = NONE;
    now = { status: "draft", updated_at: V2, updated_by: "someone" };
    const input = { id: ID, seen: V1, step: 1, form: FORM };
    // Not even when the answer before was lost: the last change is not their own.
    for (const unsure of [false, true]) {
      const out = await saveJoinerDraft({ ...input, unsure });
      expect(out).toMatchObject({ ok: false, conflict: true });
      expect(!out.ok && out.message).toMatch(
        /^Isha T\. changed this sheet on Thu 24 Dec.*11:30/,
      );
    }
    expect(calls.filter(([name]) => name === "update")).toHaveLength(2);
    now = { ...now, status: "cancelled", updated_by: null };
    const gone = await saveJoinerDraft(input);
    expect(!gone.ok && gone.message).toMatch(
      /^Somebody else cancelled this sheet/,
    );
  });

  it("the person's own save whose answer was lost is no conflict", async () => {
    writes = [NONE];
    now = { status: "draft", updated_at: V2, updated_by: ME };
    const input = { id: ID, seen: V1, step: 1, form: FORM };
    await expect(
      saveJoinerDraft({ ...input, unsure: true }),
    ).resolves.toMatchObject({ ok: true });
    expect(calls).toContainEqual(["eq", "updated_at", V2]);
    // Without a lost answer it is their other window.
    writes = [NONE];
    const other = await saveJoinerDraft(input);
    expect(!other.ok && other.message).toMatch(
      /^You changed this sheet .* in another window/,
    );
  });

  it("inserts the first save as the person, with no private key in the draft", async () => {
    await expect(saveJoinerDraft({ step: 1, form: FORM })).resolves.toEqual({
      ok: true,
      id: ID,
      checks: null,
      savedAt: "2026-12-24T05:00:00Z",
    });
    const insert = calls.find(([n]) => n === "insert")?.[1] as {
      draft: Record<string, unknown>;
    };
    expect(calls[0]).toEqual(["from", "joiner_setups"]);
    expect(Object.keys(insert.draft)).not.toContain("personal_phone");
  });

  it("refuses a save that carries a private field", async () => {
    const result = await saveJoinerDraft({
      id: ID,
      step: 2,
      form: { ...FORM, personal_phone: "+91 00000 11111" },
    });
    expect(result.ok).toBe(false);
    expect(calls).toEqual([]);
  });

  it("checks the session first", async () => {
    requireMe.mockRejectedValue(new Error("NEXT_REDIRECT /login"));
    await expect(saveJoinerDraft({ step: 1, form: FORM })).rejects.toThrow(
      "NEXT_REDIRECT",
    );
    expect(calls).toEqual([]);
  });
});

describe("createJoiner", () => {
  it("creates only the version that was read", async () => {
    const empty = {
      personal_email: "",
      personal_phone: "",
      date_of_birth: "",
      emergency_contact: "",
    };
    const create = () => createJoiner({ id: ID, seen: V1, private: empty });
    result = {
      data: null,
      error: { code: "55000", message: "This joiner sheet changed" },
    };
    now = { status: "draft", updated_at: V2, updated_by: "someone" };
    const out = await create();
    expect(out).toMatchObject({ ok: false, conflict: true });
    expect(!out.ok && out.message).toMatch(/^Isha T\. changed this sheet/);
    // Sent or created by somebody else: said with the name too.
    result = {
      data: null,
      error: { code: "22023", message: "This joiner sheet was already sent" },
    };
    now = { ...now, status: "submitted" };
    expect(await create()).toMatchObject({
      ok: false,
      conflict: true,
      message: expect.stringContaining("sent this sheet for approval"),
    });
    expect(calls.every(([name]) => name === "rpc")).toBe(true);
  });

  it("cancels only the version that was read", async () => {
    writes = [NONE];
    now = { status: "created", updated_at: V2, updated_by: "someone" };
    const out = await cancelJoiner({ id: ID, seen: V1, reason: "No longer" });
    expect(!out.ok && out.message).toMatch(/^Isha T\. created the person/);
    expect(calls).toContainEqual(["eq", "updated_at", V1]);
  });

  it("sends only the typed private fields, once, to create_joiner", async () => {
    result = { data: "p-new", error: null };
    await expect(
      createJoiner({
        id: ID,
        seen: V1,
        private: {
          personal_email: "",
          personal_phone: "+91 00000 11111",
          date_of_birth: "",
          emergency_contact: "",
        },
      }),
    ).resolves.toEqual({ ok: true, personId: "p-new", sent: false });
    expect(calls).toEqual([
      [
        "rpc",
        "create_joiner",
        {
          p_setup_id: ID,
          p_seen: V1,
          p_private: { personal_phone: "+91 00000 11111" },
        },
      ],
    ]);
  });

  it("refuses any other private field (never salary, bank, PAN or Aadhaar)", async () => {
    const result = await createJoiner({
      id: ID,
      seen: V1,
      private: {
        personal_email: "",
        personal_phone: "",
        date_of_birth: "",
        emergency_contact: "",
        salary: "1",
      },
    });
    expect(result).toEqual({ ok: false, message: "Check the private details" });
    expect(calls).toEqual([]);
  });

  it("says when the database sent the sheet for approval instead (H-1)", async () => {
    result = { data: null, error: null };
    await expect(
      createJoiner({
        id: ID,
        seen: V1,
        private: {
          personal_email: "",
          personal_phone: "",
          date_of_birth: "",
          emergency_contact: "",
        },
      }),
    ).resolves.toEqual({ ok: true, personId: null, sent: true });
    expect(calls).toEqual([
      ["rpc", "create_joiner", { p_setup_id: ID, p_seen: V1, p_private: {} }],
    ]);
  });

  it("passes on the database's plain refusal", async () => {
    result = {
      data: null,
      error: {
        code: "22023",
        message: "Fix the checks before Create: Pick a manager",
      },
    };
    const out = await createJoiner({
      id: ID,
      seen: V1,
      private: {
        personal_email: "",
        personal_phone: "",
        date_of_birth: "",
        emergency_contact: "",
      },
    });
    expect(out).toEqual({
      ok: false,
      message: "Fix the checks before Create: Pick a manager",
    });
  });
});

describe("the private step after the approval", () => {
  it("sends only the typed fields to save_joiner_private", async () => {
    result = { data: "saved", error: null };
    await expect(
      saveJoinerPrivate({
        id: ID,
        private: {
          personal_email: "",
          personal_phone: "+91 00000 11111",
          date_of_birth: "",
          emergency_contact: "",
        },
      }),
    ).resolves.toEqual({ ok: true });
    expect(calls).toEqual([
      [
        "rpc",
        "save_joiner_private",
        { p_setup_id: ID, p_private: { personal_phone: "+91 00000 11111" } },
      ],
    ]);
  });

  it("refuses an empty save and any other field", async () => {
    const empty = {
      personal_email: "",
      personal_phone: "",
      date_of_birth: "",
      emergency_contact: "",
    };
    expect((await saveJoinerPrivate({ id: ID, private: empty })).ok).toBe(
      false,
    );
    expect(
      (await saveJoinerPrivate({ id: ID, private: { ...empty, pan: "1" } })).ok,
    ).toBe(false);
    expect(calls).toEqual([]);
  });

  it("learns only which fields are filled", async () => {
    result = {
      data: { personal_email: true, personal_phone: false, extra: "x" },
      error: null,
    };
    await expect(loadJoinerPrivateStatus(ID)).resolves.toEqual({
      ok: true,
      filled: {
        personal_email: true,
        personal_phone: false,
        date_of_birth: false,
        emergency_contact: false,
      },
    });
  });
});
