import { beforeEach, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/lib/auth/require-me", () => ({
  requireMe: async () => ({}),
  MeUnavailableError: class extends Error {},
}));
const rpc = vi.fn();
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ rpc }),
}));
const { decideJoinerSetup } = await import("./JoinerApproval.actions");

const ID = "f9100000-0000-4000-8000-000000000001";
const V1 = "2026-12-28T09:00:00.123456+00:00";
const V2 = "2026-12-28T11:00:00.654321+00:00";
const sheet = (version: string, status = "submitted") => ({
  id: ID,
  version,
  status,
  full_name: "New Lead",
  work_email: "new.lead@kigantoglobal.test",
  submitted_at: version,
  can_decide: status === "submitted",
});
const decline = { id: ID, seen: V1, approve: false, note: "No" };
const refused = (code: string, message: string) => ({
  data: null,
  error: { code, message },
});

beforeEach(() => rpc.mockReset());

it("decides the version that was read, in one call", async () => {
  rpc.mockResolvedValue({ data: "declined", error: null });
  expect(await decideJoinerSetup(decline)).toEqual({
    ok: true,
    outcome: "declined",
  });
  expect(rpc.mock.calls).toEqual([
    [
      "decide_joiner_setup",
      { p_setup_id: ID, p_seen: V1, p_approve: false, p_note: "No" },
    ],
  ]);
  rpc.mockClear();
  expect(await decideJoinerSetup({ ...decline, seen: undefined })).toEqual({
    ok: false,
    message: "Check the decision",
  });
  expect(rpc).not.toHaveBeenCalled();
});

it("a sheet that was sent again and not read comes back to be read (L-3)", async () => {
  rpc.mockImplementation(async (name) =>
    name === "joiner_sheet_review"
      ? { data: sheet(V2), error: null }
      : refused("55000", "This joiner sheet changed"),
  );
  expect(await decideJoinerSetup(decline)).toMatchObject({
    ok: false,
    message: expect.stringContaining("read it, then decide"),
    review: { version: V2, canDecide: true },
  });
});

it("so does one that no longer waits; any other refusal keeps its own words", async () => {
  rpc.mockImplementation(async (name) =>
    name === "joiner_sheet_review"
      ? { data: sheet(V2, "cancelled"), error: null }
      : refused("22023", "This joiner sheet is not waiting for approval"),
  );
  expect(await decideJoinerSetup(decline)).toMatchObject({
    review: { status: "cancelled" },
  });
  rpc.mockImplementation(async (name) =>
    name === "joiner_sheet_review"
      ? { data: sheet(V1), error: null }
      : refused("22023", "A check is no longer green"),
  );
  expect(await decideJoinerSetup(decline)).toEqual({
    ok: false,
    message: "A check is no longer green",
  });
});
