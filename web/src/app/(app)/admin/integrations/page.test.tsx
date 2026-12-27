import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { meFor } from "@/components/layout/testing";
import type { AppRole } from "@/lib/enums";
import {
  type Connection,
  errorText,
  type Health,
  healthSummary,
  SOURCES,
} from "./_lib/integrations";
import IntegrationsPage from "./page";

const requireMe = vi.fn();
vi.mock("@/lib/auth/require-me", () => ({ requireMe: () => requireMe() }));
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  useRouter: () => ({ refresh: vi.fn() }),
}));
const saveConnection = vi.fn();
const disconnect = vi.fn();
vi.mock("./actions", () => ({
  saveConnection: (edit: unknown) => saveConnection(edit),
  disconnect: (id: unknown) => disconnect(id),
}));
let rows: { data: unknown; error: unknown };
let health: { data: unknown; error: unknown };
const from = vi.fn(() => ({
  select: () => ({ order: () => Promise.resolve(rows) }),
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ from, rpc: () => Promise.resolve(health) }),
}));

const ID = "c3010000-0000-4000-8000-000000000001";
const META = {
  id: ID,
  provider: "meta",
  account_ref: "1234567890",
  status: "connected",
  secret_ref: "integ_meta",
  token_expires_at: null as string | null,
  last_ok_at: "2026-12-24T09:00:00Z" as string | null,
  last_error: null as string | null,
};

beforeEach(() => {
  from.mockClear();
  saveConnection.mockReset().mockResolvedValue({ ok: true });
  disconnect.mockReset().mockResolvedValue({ ok: true });
  rows = { data: [], error: null };
  health = { data: [], error: null };
});
afterEach(cleanup);

async function renderAs(role: AppRole) {
  requireMe.mockResolvedValue(meFor(role));
  render(await IntegrationsPage());
}
const card = (provider: string) =>
  within(
    document.querySelector(`[data-provider="${provider}"]`) as HTMLElement,
  );

describe("/admin/integrations", () => {
  it("with nothing connected every source says so", async () => {
    await renderAs("portal_admin");
    expect(screen.getAllByText("Not connected")).toHaveLength(SOURCES.length);
  });

  it.each(["employee", "digital_marketing_head"] as const)(
    "%s: no access, and nothing is read",
    async (role) => {
      await renderAs(role);
      expect(
        screen.getByText("You do not have access to this"),
      ).toBeInTheDocument();
      expect(from).not.toHaveBeenCalled();
    },
  );

  it.each(["founder", "business_head"] as const)(
    "%s: sees the health and may change a connection (P2-T11)",
    async (role) => {
      rows.data = [META];
      health.data = [
        {
          connection_id: ID,
          token_stored: true,
          stale_since: null,
          last_run_failed: false,
          all_read: true,
        },
      ];
      await renderAs(role);
      expect(card("meta").getByText("Connected")).toBeInTheDocument();
      expect(card("meta").getByText("Stored")).toBeInTheDocument();
      expect(card("meta").getByText("No date recorded")).toBeInTheDocument();
      expect(screen.getAllByRole("button").length).toBeGreaterThan(0);
    },
  );

  it("says late, expired, missing and refused in words", async () => {
    const other = (n: number) => ID.replace(/1$/, String(n));
    rows.data = [
      META,
      {
        ...META,
        id: other(2),
        provider: "google_ads",
        secret_ref: "integ_google_ads",
        status: "token_expired",
        last_error: "http_401",
        token_expires_at: "2020-01-01T00:00:00Z",
      },
      { ...META, id: other(3), provider: "ga4" },
      { ...META, id: other(4), provider: "youtube", last_ok_at: null },
      {
        ...META,
        id: other(5),
        provider: "linkedin",
        status: "request_sent",
        last_ok_at: null,
      },
    ];
    health.data = [
      {
        connection_id: ID,
        token_stored: true,
        stale_since: "2026-12-24T09:00:00Z",
        last_run_failed: false,
        all_read: true,
      },
      {
        connection_id: other(2),
        token_stored: true,
        stale_since: null,
        last_run_failed: false,
        all_read: true,
      },
      {
        connection_id: other(3),
        token_stored: false,
        stale_since: null,
        last_run_failed: false,
        all_read: true,
      },
      {
        connection_id: other(4),
        token_stored: false,
        stale_since: null,
        last_run_failed: false,
        all_read: true,
      },
      {
        connection_id: other(5),
        token_stored: true,
        stale_since: null,
        last_run_failed: false,
        all_read: true,
      },
    ];
    await renderAs("founder");
    expect(card("meta").getByText("Data out of date")).toBeInTheDocument();
    expect(card("meta").getByText("Out of date since")).toBeInTheDocument();
    expect(
      card("google_ads").getByText(/Make a new token .* integ_google_ads/),
    ).toBeInTheDocument();
    expect(card("google_ads").getByText("Token expired")).toBeInTheDocument();
    expect(
      card("google_ads").getByText("The token was refused"),
    ).toBeInTheDocument();
    expect(card("google_ads").getByText(/^Expired /)).toBeInTheDocument();
    expect(card("ga4").getByText("Token missing")).toBeInTheDocument();
    expect(card("youtube").getByText("Not connected")).toBeInTheDocument();
    expect(card("youtube").getByText("None yet")).toBeInTheDocument();
    expect(
      card("linkedin").getByText("Waiting for the first sync"),
    ).toBeInTheDocument();
  });

  it("the form asks for a name in Vault, not a token or a password, and refuses a pasted one", async () => {
    await renderAs("portal_admin");
    fireEvent.click(screen.getByRole("button", { name: "Set up Meta" }));
    const form = within(screen.getByRole("form", { name: "Meta connection" }));
    expect(document.querySelector('input[type="password"]')).toBeNull();
    const name = form.getByLabelText("Name of the token in Vault");
    expect(name).toHaveValue("integ_meta");
    fireEvent.change(name, { target: { value: "Pasted-Token-0001" } });
    fireEvent.click(form.getByRole("button", { name: "Save" }));
    expect(screen.getByRole("alert")).toHaveTextContent("integ_");
    expect(screen.getByRole("alert")).not.toHaveTextContent("Pasted");
    expect(saveConnection).not.toHaveBeenCalled();
    fireEvent.change(name, { target: { value: "integ_meta" } });
    fireEvent.click(form.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Saved.")).toBeInTheDocument();
    expect(saveConnection).toHaveBeenCalledWith({
      provider: "meta",
      id: null,
      accountRef: "",
      secretRef: "integ_meta",
      expiresOn: "",
    });
  });

  it("late and failing come before waiting and connected, as the alert says", async () => {
    const state = async (row: object, h: object | null) => {
      cleanup();
      rows.data = [{ ...META, ...row }];
      health = h
        ? {
            data: [
              {
                connection_id: ID,
                token_stored: true,
                stale_since: null,
                last_run_failed: false,
                all_read: true,
                ...h,
              },
            ],
            error: null,
          }
        : { data: null, error: { code: "57014" } };
      await renderAs("founder");
      return document.querySelector('[data-provider="meta"] [data-tone]')
        ?.textContent;
    };
    const late = { stale_since: "2026-12-24T09:00:00Z" };
    const waiting = { status: "request_sent", last_ok_at: null };
    // Set up, every run fails, past the limit; and again after a break.
    expect(await state(waiting, { ...late, last_run_failed: true })).toBe(
      "Data out of date",
    );
    expect(await state({ status: "request_sent" }, late)).toBe(
      "Data out of date",
    );
    expect(await state(waiting, { last_run_failed: true })).toBe(
      "Last sync failed",
    );
    expect(
      await state({ last_error: "http_403" }, { last_run_failed: true }),
    ).toBe("Last sync failed");
    // R-1: an account is unread, long before the data counts as late.
    expect(await state({ last_error: "time_limit" }, { all_read: false })).toBe(
      "Not every account is read yet",
    );
    expect(await state(waiting, { all_read: false })).toBe(
      "Not every account is read yet",
    );
    expect(await state({ last_error: "no_accounts" }, {})).toBe(
      "No accounts to read",
    );
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(await state({}, null)).toBe("Health not known");
    expect(screen.getByRole("status")).toHaveTextContent(
      /could not be checked/,
    );
    warn.mockRestore();
  });

  it("the first save keeps its message after the page is read again", async () => {
    requireMe.mockResolvedValue(meFor("portal_admin"));
    const { rerender } = render(await IntegrationsPage());
    fireEvent.click(screen.getByRole("button", { name: "Set up Meta" }));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    const saved = await screen.findByText("Saved.");
    await waitFor(() => expect(saved).toHaveFocus());
    rows.data = [{ ...META, status: "request_sent", last_ok_at: null }];
    rerender(await IntegrationsPage());
    expect(await card("meta").findByText("1234567890")).toBeInTheDocument();
    expect(card("meta").getByText("Saved.")).toBeInTheDocument();
  });

  it("the keyboard goes to the question and back", async () => {
    rows.data = [META];
    await renderAs("portal_admin");
    fireEvent.click(screen.getByRole("button", { name: "Disconnect Meta" }));
    expect(screen.getByText(/Syncing from Meta stops/)).toHaveFocus();
    fireEvent.click(screen.getByRole("button", { name: "Keep it" }));
    expect(
      screen.getByRole("button", { name: "Disconnect Meta" }),
    ).toHaveFocus();
  });

  it("a server that does not answer keeps what was typed", async () => {
    saveConnection.mockRejectedValue(new Error("Failed to fetch"));
    await renderAs("portal_admin");
    fireEvent.click(screen.getByRole("button", { name: "Set up Meta" }));
    fireEvent.change(screen.getByLabelText("Business Manager ID"), {
      target: { value: "1234567890" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      /did not answer/,
    );
    expect(screen.getByLabelText("Business Manager ID")).toHaveValue(
      "1234567890",
    );
  });

  it.each([
    ["kiganto_crm", "Kiganto CRM"],
    ["finance_invoice", "Finance invoice"],
  ])("%s: no box for an account until we know its shape", async (id, name) => {
    rows.data = [
      { ...META, provider: id, account_ref: null, secret_ref: null },
    ];
    await renderAs("portal_admin");
    expect(card(id).queryByText("Account")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: `Set up ${name}` }));
    const form = within(
      screen.getByRole("form", { name: `${name} connection` }),
    );
    expect(form.queryByLabelText("Account")).toBeNull();
    fireEvent.click(form.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Saved.")).toBeInTheDocument();
    expect(saveConnection.mock.calls[0][0]).toMatchObject({ accountRef: "" });
  });

  it("disconnecting asks first", async () => {
    rows.data = [META];
    await renderAs("portal_admin");
    fireEvent.click(screen.getByRole("button", { name: "Disconnect Meta" }));
    expect(disconnect).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Disconnect" }));
    expect(await screen.findByText("Disconnected.")).toBeInTheDocument();
    expect(disconnect).toHaveBeenCalledWith(ID);
  });

  it("a database that does not answer is an error, not Not connected", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    rows = { data: null, error: { code: "57014" } };
    await renderAs("portal_admin");
    expect(
      screen.getByText(/connections could not be loaded/),
    ).toBeInTheDocument();
    expect(screen.queryByText("Not connected")).toBeNull();
    warn.mockRestore();
  });

  it("codes have words; an unknown one is shown as a code", () => {
    expect(errorText("graph.190")).toBe("The token was refused");
    expect(errorText("graph.17")).toBe("The provider refused the request");
    expect(errorText("connector_error")).toMatch(/fault in our sync/);
    expect(errorText("report_23505")).toBe("Error report_23505");
    expect(errorText("constructor")).toBe("Error constructor");
  });

  it("the home tile counts from the same states", () => {
    const meta: Connection = { ...META, status: "connected" };
    const h: Health = {
      connection_id: ID,
      token_stored: true,
      stale_since: null,
      last_run_failed: false,
      all_read: true,
    };
    const off: Connection = {
      ...meta,
      id: "x",
      provider: "ga4",
      secret_ref: null,
    };
    expect(healthSummary([], [])).toMatchObject({ text: "Not connected" });
    expect(healthSummary([meta, off], [h])).toEqual({
      text: "All working",
      tone: "ok",
      connected: 1,
    });
    expect(
      healthSummary([meta], [{ ...h, stale_since: "2026-12-24T09:00:00Z" }]),
    ).toMatchObject({ text: "1 needs attention", tone: "attention" });
    expect(
      healthSummary([{ ...meta, status: "token_expired" }], [h]),
    ).toMatchObject({ text: "1 needs attention", tone: "critical" });
    expect(healthSummary([meta], null)).toMatchObject({ tone: "attention" });
  });
});
