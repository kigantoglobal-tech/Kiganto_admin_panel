import { beforeEach, describe, expect, it, vi } from "vitest";
import { meFor } from "@/components/layout/testing";
import { disconnect, saveConnection } from "./actions";

const requireMe = vi.fn();
vi.mock("@/lib/auth/require-me", () => ({ requireMe: () => requireMe() }));
const revalidatePath = vi.fn();
vi.mock("next/cache", () => ({
  revalidatePath: (path: string) => revalidatePath(path),
}));
const calls: [string, ...unknown[]][] = [];
let result: { data: unknown; error: { code: string } | null };
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    from: (table: string) => {
      calls.push(["from", table]);
      const chain = {
        insert: (value: unknown) => (calls.push(["insert", value]), chain),
        update: (value: unknown) => (calls.push(["update", value]), chain),
        eq: (column: string, value: unknown) => (
          calls.push(["eq", column, value]),
          chain
        ),
        select: () => Promise.resolve(result),
      };
      return chain;
    },
  }),
}));

const ID = "c3010000-0000-4000-8000-000000000001";
const EDIT = {
  provider: "meta",
  id: null,
  accountRef: " 1234567890 ",
  secretRef: "integ_meta",
  expiresOn: "2027-03-12",
};
const PASTED = "Fixture-Token-Not-A-Credential-0001";

beforeEach(() => {
  calls.length = 0;
  requireMe.mockReset().mockResolvedValue(meFor("portal_admin"));
  revalidatePath.mockReset();
  result = { data: [{ id: ID }], error: null };
});

describe("saveConnection", () => {
  it("checks the session first", async () => {
    requireMe.mockRejectedValue(new Error("NEXT_REDIRECT /login"));
    await expect(saveConnection(EDIT)).rejects.toThrow("NEXT_REDIRECT");
    expect(calls).toEqual([]);
  });

  it("adds a connection with the Vault name only, never its health", async () => {
    await expect(saveConnection(EDIT)).resolves.toEqual({ ok: true });
    expect(calls).toEqual([
      ["from", "integration_connections"],
      [
        "insert",
        {
          provider: "meta",
          account_ref: "1234567890",
          secret_ref: "integ_meta",
          token_expires_at: "2027-03-12T23:59:59+05:30",
        },
      ],
    ]);
    expect(revalidatePath).toHaveBeenCalledWith("/admin/integrations");
  });

  it("changes one by id, and no expiry is null", async () => {
    await saveConnection({ ...EDIT, id: ID, expiresOn: "", accountRef: "" });
    expect(calls.slice(1)).toEqual([
      [
        "update",
        { account_ref: null, secret_ref: "integ_meta", token_expires_at: null },
      ],
      ["eq", "id", ID],
    ]);
  });

  it.each(["secretRef", "accountRef"])(
    "a token pasted into %s is refused here, unrepeated, and never sent",
    async (field) => {
      const answer = await saveConnection({ ...EDIT, [field]: PASTED });
      expect(answer.ok).toBe(false);
      expect(JSON.stringify(answer)).not.toContain(PASTED);
      expect(calls).toEqual([]);
    },
  );

  it.each([
    ["meta", "1234567890", "integ_meta_two", true],
    ["linkedin", "1234567890", "integ_meta", false],
    ["linkedin", "1234567890", "integ_linkedinx", false],
    ["meta", "AbCdEfGhIjKlMnOpQrStUv", "integ_meta", false],
    ["youtube", "yt@kigantoglobal.test", "integ_youtube", true],
    ["youtube", "@GOCSPX-abcdef", "integ_youtube", false],
    ["youtube", "Summer@2026", "integ_youtube", false],
    ["kiganto_crm", "", "integ_kiganto_crm", true],
    ["kiganto_crm", "kiganto-main", "integ_kiganto_crm", false],
    ["finance_invoice", "12345", "integ_finance_invoice", false],
  ])("%s, %s, %s: sent %s", async (provider, accountRef, secretRef, ok) => {
    const answer = await saveConnection({
      ...EDIT,
      provider,
      accountRef,
      secretRef,
    });
    expect(answer.ok).toBe(ok);
    expect(calls.length > 0).toBe(ok);
    if (!ok) expect(JSON.stringify(answer)).not.toContain(accountRef);
  });

  it("a second connection of a provider, from another tab: said in words", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    result = { data: null, error: { code: "23505" } };
    await expect(saveConnection(EDIT)).resolves.toEqual({
      ok: false,
      message:
        "This source is set up already. Reload the page and change it there.",
    });
    warn.mockRestore();
  });

  it.each(["founder", "business_head", "employee"] as const)(
    "%s: nothing is sent",
    async (role) => {
      requireMe.mockResolvedValue(meFor(role));
      await expect(saveConnection(EDIT)).resolves.toEqual({
        ok: false,
        message: "Only the Portal Admin changes connections.",
      });
      await expect(disconnect(ID)).resolves.toMatchObject({ ok: false });
      expect(calls).toEqual([]);
    },
  );

  it("a source whose token is on the server cannot be set up here", async () => {
    const answer = await saveConnection({
      ...EDIT,
      provider: "google_calendar",
    });
    expect(answer.ok).toBe(false);
    expect(calls).toEqual([]);
  });

  it("a refusal by the database is told in plain words", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    result = { data: null, error: { code: "42501" } };
    await expect(saveConnection(EDIT)).resolves.toMatchObject({ ok: false });
    result = { data: [], error: null };
    await expect(saveConnection(EDIT)).resolves.toMatchObject({ ok: false });
    expect(revalidatePath).not.toHaveBeenCalled();
    warn.mockRestore();
  });
});

describe("disconnect", () => {
  it("takes the Vault name off and deletes nothing", async () => {
    await expect(disconnect(ID)).resolves.toEqual({ ok: true });
    expect(calls.slice(1)).toEqual([
      ["update", { secret_ref: null }],
      ["eq", "id", ID],
    ]);
  });
  it("refuses something that is not an id", async () => {
    await expect(disconnect("x")).resolves.toMatchObject({ ok: false });
    expect(calls).toEqual([]);
  });
});
