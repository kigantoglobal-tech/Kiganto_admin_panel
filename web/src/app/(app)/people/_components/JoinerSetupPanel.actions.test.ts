import { beforeEach, describe, expect, it, vi } from "vitest";
import { meFor } from "@/components/layout/testing";
import {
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
let result: { data: unknown; error: { code: string; message: string } | null };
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
    return Promise.resolve(result);
  };
  return chain;
}
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    from: (table: string) => {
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

beforeEach(() => {
  calls.length = 0;
  requireMe.mockReset();
  requireMe.mockResolvedValue(meFor("hr", "hr"));
  result = {
    data: [{ id: ID, checks: null, updated_at: "2026-12-24T05:00:00Z" }],
    error: null,
  };
});

describe("saveJoinerDraft (security M1)", () => {
  it("goes on in the sheet of a first save whose answer was lost", async () => {
    const saved = result;
    result = {
      data: null,
      error: {
        code: "23505",
        message:
          'duplicate key value violates unique constraint "joiner_setups_pkey"',
      },
    };
    const save = saveJoinerDraft({ step: 1, form: FORM, new_id: ID });
    // The insert is refused; the update after it is answered.
    await vi.waitFor(() =>
      expect(calls.some(([name]) => name === "select")).toBe(true),
    );
    result = saved;
    await save;
    expect(calls.find(([name]) => name === "insert")?.[1]).toMatchObject({
      id: ID,
    });
    expect(calls.filter(([name]) => name === "update")).toHaveLength(1);
    expect(calls).toContainEqual(["eq", "id", ID]);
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
  it("sends only the typed private fields, once, to create_joiner", async () => {
    result = { data: "p-new", error: null };
    await expect(
      createJoiner({
        id: ID,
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
        { p_setup_id: ID, p_private: { personal_phone: "+91 00000 11111" } },
      ],
    ]);
  });

  it("refuses any other private field (never salary, bank, PAN or Aadhaar)", async () => {
    const result = await createJoiner({
      id: ID,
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
        private: {
          personal_email: "",
          personal_phone: "",
          date_of_birth: "",
          emergency_contact: "",
        },
      }),
    ).resolves.toEqual({ ok: true, personId: null, sent: true });
    expect(calls).toEqual([
      ["rpc", "create_joiner", { p_setup_id: ID, p_private: {} }],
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
