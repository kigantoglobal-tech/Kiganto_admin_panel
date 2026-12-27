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
const sheet = (submitted_at: string, status = "submitted") => ({
  id: ID,
  status,
  full_name: "New Lead",
  work_email: "new.lead@kigantoglobal.test",
  submitted_at,
});
const decline = {
  id: ID,
  sent: "2026-12-28T09:00",
  approve: false,
  note: "No",
};
const decisions = () =>
  rpc.mock.calls.filter(([name]) => name === "decide_joiner_setup");

beforeEach(() => rpc.mockReset());

it("decides the sheet that was read", async () => {
  rpc.mockImplementation(async (name) => ({
    data: name === "joiner_sheet_review" ? sheet(decline.sent) : "declined",
    error: null,
  }));
  expect(await decideJoinerSetup(decline)).toEqual({
    ok: true,
    outcome: "declined",
  });
  expect(decisions()).toHaveLength(1);
});

it("never decides a sheet that was sent again and not read (L-3)", async () => {
  rpc.mockResolvedValue({ data: sheet("2026-12-28T11:00"), error: null });
  for (const input of [decline, { ...decline, approve: true, note: undefined }])
    expect(await decideJoinerSetup(input)).toMatchObject({
      ok: false,
      message: expect.stringContaining("sent this sheet again"),
    });
  expect(decisions()).toEqual([]);
});
