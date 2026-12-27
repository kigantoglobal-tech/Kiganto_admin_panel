import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AppRole } from "@/lib/enums";
import { meFor } from "@/components/layout/testing";
import MyPersonPage from "@/app/(app)/people/me/page";
import MyAccessPage from "./access/page";
import MyCalendarPage from "./calendar/page";
import MyProfilePage from "./profile/page";

// The pages the Get started steps lead to (P4-T12).
let me = meFor("employee", "social_media");
const loadPerson = vi.hoisted(() => vi.fn());
let tables: Record<string, unknown[]> = {};

vi.mock("@/lib/auth/require-me", () => ({ requireMe: async () => me }));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`redirect ${to}`);
  },
  useRouter: () => ({ refresh: () => {} }),
}));
vi.mock("@/app/(app)/people/_lib/data", async (original) => ({
  ...(await original<typeof import("@/app/(app)/people/_lib/data")>()),
  loadPerson,
}));
vi.mock("@/app/(app)/calendar/_lib/data", () => ({
  loadCalendarStatus: async () => ({ connected: false, lastOkAt: null }),
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    from: (table: string) => {
      const result = { data: tables[table] ?? [], error: null };
      const query = {
        select: () => query,
        eq: () => query,
        not: () => query,
        order: async () => result,
        maybeSingle: async () => ({
          data: (tables[table] ?? [])[0] ?? null,
          error: null,
        }),
      };
      return query;
    },
  }),
}));

const as = (role: AppRole) => {
  me = meFor(role, "social_media");
};
beforeEach(() => {
  as("employee");
  tables = {};
  loadPerson.mockReset().mockResolvedValue({
    id: me.person.id,
    name: "Jai T.",
    full_name: "Jai Test",
    work_email: "jai@kigantoglobal.test",
    work_phone: null,
    role: "employee",
    designation: null,
    unit: { name: "Agency" },
    department: { name: "Social Media" },
    manager: { id: "m", name: "Isha T." },
    working_days: [1, 2, 3, 4, 5],
    daily_update_required: true,
    location: null,
    joined_on: null,
  });
});
afterEach(cleanup);

describe("my profile", () => {
  it("shows what to check, what is missing as missing, and who changes it", async () => {
    render(await MyProfilePage());
    screen.getByText("Isha T.");
    screen.getByText("Mon, Tue, Wed, Thu, Fri");
    expect(screen.getAllByText("Not recorded").length).toBeGreaterThan(2);
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(
      screen.getAllByRole("link").map((a) => a.getAttribute("href")),
    ).toEqual([
      "/people?tab=hr-requests",
      "/settings",
      "/settings/delegation",
      "/people/me",
    ]);
  });

  it("HR is not sent to itself, and a failed read is said", async () => {
    as("hr");
    render(await MyProfilePage());
    screen.getByText(/^Another HR person, the Business Head or the Founder/);
    for (const [role, words] of [
      ["business_head", /^The Founder changes your record/],
      ["founder", /^Another Founder changes your record/],
    ] as const) {
      cleanup();
      as(role);
      render(await MyProfilePage());
      screen.getByText(words);
      expect(screen.queryByRole("link", { name: "HR requests" })).toBeNull();
    }
    cleanup();
    loadPerson.mockResolvedValue("error");
    render(await MyProfilePage());
    screen.getByText(/could not be loaded/);
  });
});

describe("my calendar", () => {
  it("says there is nothing to connect; only the Portal Admin gets the way to Integrations", async () => {
    render(await MyCalendarPage());
    screen.getByText(/^You have nothing to connect yourself/);
    screen.getByText(/^Google Calendar is not connected/);
    expect(screen.queryByRole("link", { name: "Integrations" })).toBeNull();
    cleanup();
    as("portal_admin");
    render(await MyCalendarPage());
    screen.getByRole("link", { name: "Integrations" });
  });
});

describe("my access", () => {
  it("lists what I oversee by role, head or lead and what was granted, without a name I cannot read", async () => {
    tables = {
      business_units: [
        { id: "u", code: "studio", name: "Studio" },
        { id: "s", code: "shared", name: "Shared functions" },
      ],
      departments: [],
    };
    const grant = { scope_id: "x", expires_at: null };
    me = {
      ...meFor("operations_head", null),
      grants: [
        { ...grant, id: "g1", scope_type: "unit" },
        { ...grant, id: "g2", scope_type: "brand" },
      ],
    };
    render(await MyAccessPage());
    const said = (term: string) =>
      screen.getByText(term).nextElementSibling?.textContent;
    expect(said("Units you oversee, by role")).toBe("Studio");
    expect(said("Units you head")).toBe("Studio, Shared functions");
    screen.getByText("Unit: Studio");
    screen.getByText("A brand");
    screen.getByText("None");
    cleanup();
    as("digital_marketing_head");
    render(await MyAccessPage());
    expect(screen.queryByText("Units you oversee, by role")).toBeNull();
  });
});

describe("/people/me", () => {
  const go = (query: Record<string, string>) =>
    MyPersonPage({ searchParams: Promise.resolve(query) });
  it("leads to my own page, and policies to where I acknowledge them", async () => {
    await expect(go({})).rejects.toThrow(`redirect /people/${me.person.id}`);
    await expect(go({ tab: "policies" })).rejects.toThrow(
      "redirect /people?tab=policies",
    );
    await expect(go({ tab: "leave" })).rejects.toThrow(
      `redirect /people/${me.person.id}?tab=leave`,
    );
  });
});
