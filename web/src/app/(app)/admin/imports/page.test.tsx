import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { meFor } from "@/components/layout/testing";
import type { AppRole } from "@/lib/enums";
import ImportsPage from "./page";

const requireMe = vi.fn();
vi.mock("@/lib/auth/require-me", () => ({ requireMe: () => requireMe() }));
const loadTemplates = vi.fn();
vi.mock("./_lib/import-api", () => ({ loadTemplates: () => loadTemplates() }));
const loadHistory = vi.fn();
vi.mock("./_lib/history", () => ({ loadHistory: () => loadHistory() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("./actions", () => ({ cancelImport: vi.fn(), loadProblems: vi.fn() }));

/** P1-T24: the roles that load brands.csv and brand_members.csv. */
const BRAND_UPLOADERS = [
  "founder",
  "business_head",
  "digital_marketing_head",
  "operations_head",
  "sales_head",
  "account_manager",
  "team_lead",
] as const;

/** The Founder and the Business Head (P2-T11). */
const ALL_BUT_PRIVATE = [
  "business_units",
  "people",
  "brands",
  "brand_members",
  "invoices",
  "payments",
];

/** GET /import/templates as the function answers it for each role: what its rows may be (handler.ts `offers`). */
function templatesFor(role: AppRole) {
  const allowed: Record<string, string[]> = {
    hr: ["people", "people_private"],
    finance: ["invoices", "payments"],
    portal_admin: ["business_units"],
    ...Object.fromEntries(BRAND_UPLOADERS.map((r) => [r, ["brand_members"]])),
    founder: ALL_BUT_PRIVATE,
    business_head: ALL_BUT_PRIVATE,
    sales_head: ["brands", "brand_members"],
  };
  return [
    { sheet: "business_units", order: 1, columns: ["code", "name"] },
    { sheet: "people", order: 7, columns: ["work_email", "full_name"] },
    { sheet: "people_private", order: 8, columns: ["person_work_email"] },
    { sheet: "brands", order: 12, columns: ["slug", "name"] },
    {
      sheet: "brand_members",
      order: 14,
      columns: ["brand_slug", "person_work_email"],
    },
    { sheet: "invoices", order: 24, columns: ["brand_slug", "amount_inr"] },
    { sheet: "payments", order: 25, columns: ["brand_slug", "invoice_number"] },
  ].map((item) => ({
    ...item,
    may_upload: (allowed[role] ?? []).includes(item.sheet),
  }));
}

beforeEach(() => {
  requireMe.mockReset();
  loadTemplates.mockReset();
  loadHistory.mockReset();
  loadHistory.mockResolvedValue([]);
});
afterEach(cleanup);

async function renderAs(role: AppRole, department: string | null = null) {
  requireMe.mockResolvedValue(meFor(role, department));
  loadTemplates.mockResolvedValue(templatesFor(role));
  render(await ImportsPage());
}

function sheetOptions() {
  return within(screen.getByLabelText("Sheet"))
    .getAllByRole("option")
    .map((option) => option.getAttribute("value"));
}

describe("/admin/imports", () => {
  it("checks the session first and renders nothing when it redirects", async () => {
    requireMe.mockRejectedValue(new Error("NEXT_REDIRECT /login"));
    await expect(ImportsPage()).rejects.toThrow("NEXT_REDIRECT /login");
    expect(loadTemplates).not.toHaveBeenCalled();
    expect(loadHistory).not.toHaveBeenCalled();
  });

  it.each(["employee", "talent", "sales_exec", "sales_ops"] as const)(
    "a %s gets the no-access panel and nothing is read",
    async (role) => {
      await renderAs(role);
      expect(
        screen.getByRole("heading", { level: 1, name: "Imports" }),
      ).toBeInTheDocument();
      expect(
        screen.getByRole("heading", {
          level: 2,
          name: "You do not have access to this",
        }),
      ).toBeInTheDocument();
      expect(screen.queryByLabelText("Sheet")).toBeNull();
      expect(loadTemplates).not.toHaveBeenCalled();
      expect(loadHistory).not.toHaveBeenCalled();
    },
  );

  it("Finance can pick invoices and payments only, never people", async () => {
    await renderAs("finance", "finance");
    expect(sheetOptions()).toEqual(["invoices", "payments"]);
    expect(
      screen.getByRole("link", { name: /Download the invoices\.csv template/ }),
    ).toHaveAttribute("download", "invoices.csv");
  });

  it("HR can pick people and people_private", async () => {
    await renderAs("hr", "hr");
    expect(sheetOptions()).toEqual(["people", "people_private"]);
  });

  it("the Portal Admin is offered no business sheet, and reads no rule for one", async () => {
    await renderAs("portal_admin");
    expect(sheetOptions()).toEqual(["business_units"]);
    expect(document.body.textContent).not.toMatch(
      /every sheet|only the Founder, the Business Head|Payments: name|What those clients/,
    );
    cleanup();
    await renderAs("finance", "finance");
    expect(document.body.textContent).toMatch(/Payments: name the invoice/);
  });

  it.each(BRAND_UPLOADERS)(
    "a %s can pick the sheets whose rows it may write (P1-T24, P2-T11)",
    async (role) => {
      await renderAs(role);
      expect(sheetOptions()).toEqual(
        ["founder", "business_head"].includes(role)
          ? ALL_BUT_PRIVATE
          : role === "sales_head"
            ? ["brands", "brand_members"]
            : ["brand_members"],
      );
      expect(loadTemplates).toHaveBeenCalledTimes(1);
      expect(loadHistory).toHaveBeenCalledTimes(1);
    },
  );

  it("tells the Founder the history is every import, and an Account Manager it is their own", async () => {
    await renderAs("founder", "management");
    expect(
      screen.getByText(/^Every import, newest first\./),
    ).toBeInTheDocument();
    cleanup();
    await renderAs("account_manager", "account_management");
    expect(
      screen.getByText(/^Your imports, newest first\./),
    ).toBeInTheDocument();
  });

  it("shows the error state when the templates or the history cannot be loaded", async () => {
    requireMe.mockResolvedValue(meFor("hr", "hr"));
    loadTemplates.mockResolvedValue(null);
    loadHistory.mockResolvedValue(null);
    render(await ImportsPage());
    expect(
      screen.getByRole("heading", {
        name: "The import templates could not be loaded",
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", {
        name: "The import history could not be loaded",
      }),
    ).toBeInTheDocument();
  });

  it("shows the empty state with no imports yet", async () => {
    await renderAs("hr", "hr");
    expect(
      screen.getByRole("heading", { name: "No imports yet" }),
    ).toBeInTheDocument();
  });
});
