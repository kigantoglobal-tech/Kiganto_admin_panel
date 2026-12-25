import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { meFor } from "@/components/layout/testing";
import type { AppRole } from "@/lib/enums";
import { errorText, SOURCES } from "./_lib/integrations";
import IntegrationsPage from "./page";

const requireMe = vi.fn();
vi.mock("@/lib/auth/require-me", () => ({ requireMe: () => requireMe() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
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

  it.each(["business_head", "employee", "digital_marketing_head"] as const)(
    "%s: no access, and nothing is read",
    async (role) => {
      await renderAs(role);
      expect(
        screen.getByText("You do not have access to this"),
      ).toBeInTheDocument();
      expect(from).not.toHaveBeenCalled();
    },
  );

  it("the Founder reads and changes nothing", async () => {
    rows.data = [META];
    health.data = [
      { connection_id: ID, token_stored: true, stale_since: null },
    ];
    await renderAs("founder");
    expect(card("meta").getByText("Connected")).toBeInTheDocument();
    expect(card("meta").getByText("Stored")).toBeInTheDocument();
    expect(card("meta").getByText("No date recorded")).toBeInTheDocument();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("says late, expired, missing and refused in words", async () => {
    const other = (n: number) => ID.replace(/1$/, String(n));
    rows.data = [
      META,
      {
        ...META,
        id: other(2),
        provider: "google_ads",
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
      },
      { connection_id: other(2), token_stored: true, stale_since: null },
      { connection_id: other(3), token_stored: false, stale_since: null },
      { connection_id: other(4), token_stored: false, stale_since: null },
      { connection_id: other(5), token_stored: true, stale_since: null },
    ];
    await renderAs("founder");
    expect(card("meta").getByText("Data out of date")).toBeInTheDocument();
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

  it("an unknown code is shown as a code", () => {
    expect(errorText("graph.190")).toBe("Error graph.190");
  });
});
