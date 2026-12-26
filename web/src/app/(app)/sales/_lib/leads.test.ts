import { beforeEach, describe, expect, it, vi } from "vitest";
import { meFor } from "@/components/layout/testing";
import { APP_ROLES } from "@/lib/enums";
import { timeLeft } from "./lead-model";
import { loadLeadChecks, loadRouting } from "./leads";

const requireMe = vi.fn();
vi.mock("@/lib/auth/require-me", () => ({ requireMe: () => requireMe() }));

let answers: Record<string, { data?: unknown; error?: unknown }> = {};
let calls: Record<string, [string, unknown[]][]> = {};
function chain(on: string) {
  const steps: [string, unknown[]][] = (calls[on] = []);
  const proxy: unknown = new Proxy(
    {},
    {
      get: (_, name: string) =>
        name === "then"
          ? (resolve: (value: unknown) => void) =>
              resolve({ data: [], error: null, ...answers[on] })
          : (...args: unknown[]) => {
              steps.push([name, args]);
              return proxy;
            },
    },
  );
  return proxy;
}
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ from: chain, rpc: chain }),
}));

beforeEach(() => {
  answers = {};
  calls = {};
  requireMe.mockReset().mockResolvedValue(meFor("sales_ops"));
});

describe("the routing queue", () => {
  it("asks for open leads without an owner, oldest first", async () => {
    answers.opportunities_public = {
      data: [{ id: "l1" }, { id: "l2" }],
    };
    answers.lead_duplicates = { data: [{ lead_id: "l2", visible: 1 }] };
    answers.lead_intake_facts = {
      data: [{ lead_id: "l1", enquiry: "Hello" }],
    };
    answers.meta_leads_waiting = { data: [{ waiting: 2, lost: 1 }] };
    const routing = await loadRouting();
    const steps = calls.opportunities_public;
    expect(steps).toContainEqual(["is", ["owner_id", null]]);
    expect(steps).toContainEqual(["is", ["duplicate_of", null]]);
    expect(steps).toContainEqual(["in", ["stage", ["lead", "contacted"]]]);
    expect(steps).toContainEqual([
      "or",
      ["qualification.is.null,qualification.neq.disqualified"],
    ]);
    expect(steps.find(([name]) => name === "order")).toEqual([
      "order",
      ["created_at", { ascending: true }],
    ]);
    expect(routing?.leads).toMatchObject([
      { id: "l1", facts: { enquiry: "Hello" }, duplicates: null },
      { id: "l2", facts: null, duplicates: { visible: 1 } },
    ]);
    expect(routing?.meta).toEqual({ waiting: 2, lost: 1 });
  });
  it("tells apart no duplicates and not looked up", async () => {
    answers.opportunities_public = { data: [{ id: "l1" }] };
    answers.lead_duplicates = { error: { code: "57014" } };
    answers.meta_leads_waiting = { error: { code: "57014" } };
    const routing = await loadRouting();
    expect(routing?.leads[0].duplicates).toBeNull();
    expect(routing?.meta).toBeNull();
    expect((await loadLeadChecks("l1", null)).duplicates).toBeNull();
  });
  it.each(APP_ROLES)(
    "reaches the database for %s only if they route",
    async (role) => {
      requireMe.mockResolvedValue(meFor(role));
      await loadRouting();
      expect(Object.keys(calls).length > 0).toBe(
        ["founder", "business_head", "sales_head", "sales_ops"].includes(role),
      );
    },
  );
});

describe("the time left", () => {
  const now = new Date("2027-01-04T12:00:00Z");
  const at = (minutes: number) =>
    new Date(now.getTime() + minutes * 60_000).toISOString();
  it("counts working time, and is late after the deadline also at night", () => {
    expect(timeLeft(at(80), 80, now)).toEqual({
      text: "1 h 20 min left",
      late: false,
    });
    expect(timeLeft(at(5), 0, now)).toEqual({ text: "due now", late: false });
    expect(timeLeft(at(-120), -120, now)).toEqual({
      text: "late by 2 h",
      late: true,
    });
    expect(timeLeft(at(-30), 0, now)).toEqual({ text: "late", late: true });
  });
});
