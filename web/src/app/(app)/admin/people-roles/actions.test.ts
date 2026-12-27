import { beforeEach, describe, expect, it, vi } from "vitest";
import { endGrant, giveRemit, saveExit, saveLead, savePlace } from "./actions";

const requireMe = vi.hoisted(() => vi.fn());
vi.mock("@/lib/auth/require-me", () => ({ requireMe }));
const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ rpc }),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const ID = "40900000-0000-4000-8000-000000000003";
const U = "b0000000-0000-4000-8000-000000000001";
const D = "c0000000-0000-4000-8000-000000000001";
const M = "a0000000-0000-4000-8000-000000000009";
const WAS = { role: "employee", unit_id: U, department_id: D, manager_id: M };
const form = (values: Record<string, string>) => {
  const data = new FormData();
  for (const [name, value] of Object.entries(values)) data.set(name, value);
  return data;
};
const place = (over = {}) =>
  form({
    id: ID,
    role: "team_lead",
    place: `${U}/${D}`,
    manager_id: M,
    was: JSON.stringify(WAS),
    ...over,
  });
const exit = (over = {}) =>
  form({
    id: ID,
    exit_on: "2055-01-04",
    was: JSON.stringify({ exit_on: null, employment_status: "active" }),
    ...over,
  });

beforeEach(() => {
  vi.clearAllMocks();
  requireMe.mockResolvedValue({});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

describe("People and roles actions", () => {
  it("every one asks for a session first", async () => {
    requireMe.mockRejectedValue(new Error("redirect"));
    for (const action of [savePlace, saveExit, giveRemit, endGrant, saveLead])
      await expect(action({}, form({ id: ID }))).rejects.toThrow("redirect");
    expect(rpc).not.toHaveBeenCalled();
  });

  it("sends the new place with what the form was filled with, and keeps what was stored", async () => {
    rpc.mockResolvedValue({
      data: { ...WAS, role: "team_lead", changed: true },
      error: null,
    });
    const answer = await savePlace({}, place());
    expect(rpc).toHaveBeenCalledWith("change_person_place", {
      p_person_id: ID,
      p_role: "team_lead",
      p_unit_id: U,
      p_department_id: D,
      p_manager_id: M,
      p_was: WAS,
    });
    expect(answer).toMatchObject({
      saved: true,
      stored: { ...WAS, role: "team_lead" },
    });
  });

  it("says that HR waits for the Founder, and fills the form with the role they kept", async () => {
    rpc.mockResolvedValue({
      data: { ...WAS, changed: true, hr_waits: true },
      error: null,
    });
    const answer = await savePlace({}, place({ role: "hr" }));
    expect(answer.message).toBe(
      "Saved. Their role stays until the Founder approves that they become HR.",
    );
    expect(answer.stored).toEqual(WAS);
  });

  it("an old form is refused, keeps what was typed and asks to load the new values", async () => {
    rpc.mockResolvedValue({
      data: null,
      error: {
        code: "P0001",
        details: "stale",
        message: "Someone changed this person since you opened the page",
      },
    });
    expect(await savePlace({}, place())).toMatchObject({
      stale: true,
      error: "Someone changed this person since you opened the page.",
      values: { role: "team_lead" },
    });
  });

  it("never repeats a technical error", async () => {
    rpc.mockResolvedValue({
      data: null,
      error: {
        code: "42501",
        message:
          'new row violates row-level security policy for table "people"',
      },
    });
    expect((await savePlace({}, place())).error).toBe(
      "It could not be saved. Try again in a moment.",
    );
  });

  it("a form without its old values, or with another shape, is not sent", async () => {
    expect((await savePlace({}, place({ was: "{}" }))).error).toBe(
      "Open the page again.",
    );
    expect(
      (await savePlace({}, place({ role: "owner" }))).fields,
    ).toHaveProperty("role");
    expect(rpc).not.toHaveBeenCalled();
  });

  it("a lead is not sent without its old value or with another shape", async () => {
    const lead = (over = {}) =>
      form({
        scope: "department",
        id: D,
        person_id: M,
        was: JSON.stringify({ person_id: null }),
        ...over,
      });
    expect((await saveLead({}, lead({ was: "x" }))).error).toBe(
      "Open the page again.",
    );
    expect((await saveLead({}, lead({ scope: "team" }))).fields).toHaveProperty(
      "scope",
    );
    expect(
      (await saveLead({}, lead({ person_id: "me" }))).fields,
    ).toHaveProperty("person_id");
    expect(rpc).not.toHaveBeenCalled();
    rpc.mockResolvedValue({ data: { changed: false }, error: null });
    expect((await saveLead({}, lead())).message).toBe("Nothing to change.");
  });

  it("the last day, leaving now and taking it back", async () => {
    rpc.mockResolvedValue({
      data: {
        changed: true,
        exit_on: "2055-01-04",
        employment_status: "notice",
      },
      error: null,
    });
    expect((await saveExit({}, exit())).message).toMatch(/ends after that day/);
    expect(rpc).toHaveBeenLastCalledWith(
      "set_person_exit",
      expect.objectContaining({
        p_exit_on: "2055-01-04",
        p_left: false,
        p_confirmed: false,
      }),
    );
    await saveExit({}, exit({ exit_on: "", left: "on", confirmed: "on" }));
    expect(rpc).toHaveBeenLastCalledWith(
      "set_person_exit",
      expect.objectContaining({
        p_exit_on: null,
        p_left: true,
        p_confirmed: true,
      }),
    );
    // The button wins over a tick that is still in the form.
    await saveExit({}, exit({ left: "on", back: "yes" }));
    expect(rpc).toHaveBeenLastCalledWith(
      "set_person_exit",
      expect.objectContaining({ p_exit_on: null, p_left: false }),
    );
    rpc.mockClear();
    expect((await saveExit({}, exit({ exit_on: "" }))).fields).toHaveProperty(
      "exit_on",
    );
    expect(rpc).not.toHaveBeenCalled();
  });

  it("gives a unit to oversee, and ends a grant through the access function", async () => {
    rpc.mockResolvedValue({ data: ID, error: null });
    await giveRemit(
      {},
      form({ id: ID, scope: `unit:${U}`, reason: " covers Tech " }),
    );
    expect(rpc).toHaveBeenLastCalledWith("grant_remit", {
      p_person_id: ID,
      p_scope_type: "unit",
      p_scope_id: U,
      p_reason: "covers Tech",
    });
    expect(
      (await giveRemit({}, form({ id: ID, scope: `brand:${U}`, reason: "x" })))
        .fields,
    ).toHaveProperty("scope");
    expect(await endGrant({}, form({ id: ID }))).toMatchObject({ saved: true });
    expect(rpc).toHaveBeenLastCalledWith(
      "revoke_access_grant",
      expect.objectContaining({ p_grant_id: ID }),
    );
  });
});
