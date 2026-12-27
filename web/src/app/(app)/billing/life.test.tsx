import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CHANGED } from "@/app/(app)/sales/_lib/errors";
import { meFor } from "@/components/layout/testing";
import { ContractLife } from "./_components/ContractLife";
import {
  deliverablesText,
  eventText,
  type LifeContract,
  movesOf,
  stateText,
} from "./_lib/life";
import { moveContract } from "./life-actions";

const requireMe = vi.fn();
vi.mock("@/lib/auth/require-me", () => ({ requireMe: () => requireMe() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
}));
const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ rpc }),
}));

const ID = "c0000000-0000-4000-8000-000000000001";
const NOW = new Date("2027-03-22T06:00:00Z");
const row = (change: Partial<LifeContract> = {}): LifeContract => ({
  id: ID,
  number: "KG-9",
  status: "active",
  end_on: null,
  paused_on: null,
  status_reason: null,
  end_decided_at: null,
  end_reason: null,
  ended_at: null,
  updated_at: "v1",
  ...change,
});
const PLANNED = row({
  end_on: "2027-04-30",
  end_decided_at: "2027-03-01T05:00:00Z",
  end_reason: "Not renewed",
  // A pause and its end since then have a reason of their own.
  status_reason: "Shop open again",
});
const PAUSED = row({
  status: "paused",
  paused_on: "2027-03-01",
  status_reason: "Season over",
});
const ended = (ended_at: string | null) =>
  row({
    status: "ended",
    end_on: "2027-03-14",
    status_reason: "Left",
    ended_at,
  });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  requireMe.mockReset();
  requireMe.mockResolvedValue(meFor("sales_head"));
  rpc.mockReset();
  rpc.mockResolvedValue({ data: "v2", error: null });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("what is offered and said", () => {
  it.each([
    [row(), ["end", "pause"]],
    [PLANNED, ["keep", "pause"]],
    [PAUSED, ["end", "resume"]],
    [ended("2027-03-15T06:00:00Z"), ["reopen"]],
    [ended("2027-03-15T05:59:00Z"), []],
    [ended(null), []],
    [row({ status: "draft" }), []],
  ])("%#: %j", (contract, moves) => {
    expect(movesOf(contract, NOW.getTime())).toEqual(moves);
  });

  it("a term that runs out is not an end", () => {
    expect(stateText(row())).toBe("No end planned.");
    expect(stateText(row({ end_on: "2027-04-30" }))).toMatch(
      /^Its term runs to .*30 Apr.*2027\. It does not end by itself/,
    );
    expect(stateText(PLANNED)).toMatch(
      /^Ends on .*30 Apr.*2027\. Reason: Not renewed$/,
    );
    expect(stateText(PAUSED)).toMatch(/^Paused since .*Reason: Season over$/);
    expect(stateText(ended(null))).toMatch(/^Ended on .*14 Mar.*Reason: Left$/);
  });

  it("deliverables go by the brand's own status", () => {
    expect(deliverablesText("active")).toMatch(/^Deliverables .* go on/);
    expect(deliverablesText("notice")).toMatch(
      /stop after the latest last day/,
    );
    expect(deliverablesText("paused")).toMatch(/no deliverables are asked for/);
    expect(deliverablesText("churned")).toMatch(
      /no deliverables are asked for/,
    );
  });

  it("knows every step of the history", () => {
    const event = { contract_id: ID, at: "x", reason: null, who: "x" };
    for (const what of [
      "started",
      "end_planned",
      "end_withdrawn",
      "ended",
      "paused",
      "resumed",
      "reopened",
      "cancelled",
    ])
      expect(eventText({ ...event, what, day: null })).not.toBe("Changed");
  });
});

describe("ContractLife", () => {
  const show = (canMove: boolean, contracts = [row()]) =>
    render(
      <ContractLife
        slug="demo-foods"
        brandStatus="active"
        contracts={contracts}
        events={[
          {
            contract_id: ID,
            at: "2027-03-01T05:00:00Z",
            what: "resumed",
            day: "2027-03-01",
            reason: "New season",
            who: "Esha T.",
          },
        ]}
        canMove={canMove}
        today="2027-03-22"
        now={NOW}
      />,
    );

  it("says what changes before anything is saved, and links to the brand's own status", () => {
    show(true);
    for (const words of [
      /The invoice for the month of the last day is still asked for/,
      /No invoice is asked for, also not this month/,
      /Its monthly fees count on the home until the last day/,
      /can no longer open it/,
      /it can be reopened for 7 days/,
      /Nobody is sent a message/,
    ])
      expect(document.body).toHaveTextContent(words);
    expect(
      screen.getByRole("link", { name: "edit the brand to change its status" }),
    ).toHaveAttribute("href", "/brands/demo-foods?tab=overview#brand-about");
    fireEvent.click(screen.getByRole("button", { name: "End contract KG-9" }));
    expect(
      screen.getByRole("form", { name: "End contract KG-9" }),
    ).toHaveTextContent("Yes, end it from that day");
  });

  it("whoever only reads sees the state and the history, and no form", () => {
    show(false, [row(), PAUSED, ended("2027-03-21T06:00:00Z")]);
    expect(screen.queryAllByRole("button")).toEqual([]);
    expect(document.body).not.toHaveTextContent("When a contract ends");
    expect(document.body).toHaveTextContent(
      /Resumed from .*Reason: New season \(Esha T\./,
    );
  });
});

describe("moveContract", () => {
  const VALUES = { day: "2027-03-31", reason: " Client left ", confirmed: "" };

  it("checks the session first", async () => {
    requireMe.mockRejectedValue(new Error("NEXT_REDIRECT /login"));
    await expect(moveContract("a", ID, "end", VALUES, "v1")).rejects.toThrow();
    expect(rpc).not.toHaveBeenCalled();
  });

  it("sends the step with the version that was seen", async () => {
    expect(await moveContract("a", ID, "end", VALUES, "v1")).toEqual({
      ok: true,
      message: "Saved.",
      base: "v2",
    });
    expect(rpc).toHaveBeenCalledWith("move_contract", {
      p_id: ID,
      p_move: "end",
      p_day: "2027-03-31",
      p_reason: "Client left",
      p_seen: "v1",
    });
  });

  it("asks once more when the last day has passed; today it does not", async () => {
    const past = { ...VALUES, day: "2027-03-21" };
    expect(await moveContract("a", ID, "end", past, "v1")).toMatchObject({
      ok: false,
      fields: { day: expect.stringMatching(/^The last day has passed/) },
    });
    expect(rpc).not.toHaveBeenCalled();
    expect(
      (await moveContract("a", ID, "end", { ...past, confirmed: "yes" }, "v1"))
        .ok,
    ).toBe(true);
    expect(
      (await moveContract("a", ID, "end", { ...past, day: "2027-03-22" }, "v1"))
        .ok,
    ).toBe(true);
  });

  it("needs a day for a pause, none for reopening, and always a reason", async () => {
    expect(
      await moveContract("a", ID, "pause", { day: "", reason: "" }, "v1"),
    ).toMatchObject({
      fields: { day: "Add the day.", reason: "Give a reason." },
    });
    await moveContract("a", ID, "reopen", { day: "", reason: "Mistake" }, "v1");
    expect(rpc).toHaveBeenCalledWith(
      "move_contract",
      expect.objectContaining({ p_move: "reopen", p_day: null }),
    );
  });

  it("shows the database's own sentence, a change by someone else, and no detail", async () => {
    const fail = (error: object) =>
      rpc.mockResolvedValue({ data: null, error });
    const own =
      "This contract ended more than 7 days ago, or before the panel. Make a new contract.";
    fail({ code: "P0001", message: own });
    const go = () =>
      moveContract("a", ID, "reopen", { day: "", reason: "Mistake" }, "v1");
    expect(await go()).toEqual({ ok: false, error: own });
    fail({ code: "P0001", details: "changed", message: "x" });
    expect(await go()).toEqual({ ok: false, error: CHANGED });
    fail({ code: "42501", message: "row-level security" });
    expect(await go()).toEqual({
      ok: false,
      error: "You cannot end, pause or reopen this contract.",
    });
  });
});
