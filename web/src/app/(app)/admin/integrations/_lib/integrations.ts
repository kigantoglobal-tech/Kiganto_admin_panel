import { z } from "zod";
import { type AppRole, enumLabel, type EnumValue } from "@/lib/enums";

/**
 * /admin/integrations (P3-T01, docs/04 §3, docs/08). The Portal Admin sets
 * connections up, the Founder reads them. The Business Head reads sync runs
 * but not connections (the policy on integration_connections), so they get
 * the no-access panel with a link to the runs. UI only: RLS and the guard on
 * the table decide (G-04).
 */
export type IntegrationsAccess = "write" | "read" | "none";

export function integrationsAccess(role: AppRole): IntegrationsAccess {
  if (role === "portal_admin") return "write";
  if (role === "founder") return "read";
  return "none";
}

export type Provider = EnumValue<"provider">;

export interface Source {
  provider: Provider;
  /** What the panel reads from it. */
  reads: string;
  /** What account_ref holds. */
  accountLabel: string;
  /** False: its token is in the server's own settings, not under a Vault name. */
  vault: boolean;
}

/** The company-level sources of docs/08. Email and push are set up on the server, not here. */
export const SOURCES: readonly Source[] = [
  {
    provider: "meta",
    reads: "Ad accounts, campaigns and results; Instagram and Facebook pages",
    accountLabel: "Business Manager ID",
    vault: true,
  },
  {
    provider: "google_ads",
    reads: "Ad accounts, campaigns and results",
    accountLabel: "Manager account ID",
    vault: true,
  },
  {
    provider: "ga4",
    reads: "Website sessions and key events",
    accountLabel: "Service account address",
    vault: true,
  },
  {
    provider: "search_console",
    reads: "Search clicks, impressions and positions",
    accountLabel: "Service account address",
    vault: true,
  },
  {
    provider: "youtube",
    reads: "Channel views and subscribers",
    accountLabel: "Google account",
    vault: true,
  },
  {
    provider: "linkedin",
    reads: "Page followers and post results",
    accountLabel: "Organisation ID",
    vault: true,
  },
  {
    provider: "google_calendar",
    reads: "Meetings, answers and busy times",
    accountLabel: "Service account address",
    vault: false,
  },
  {
    provider: "kiganto_crm",
    reads: "Leads",
    accountLabel: "Account",
    vault: true,
  },
  {
    provider: "finance_invoice",
    reads: "Invoices and payments",
    accountLabel: "Account",
    vault: true,
  },
];

export const CONNECTION_COLUMNS =
  "id, provider, account_ref, status, secret_ref, token_expires_at, last_ok_at, last_error";

export const connectionSchema = z.object({
  id: z.string(),
  provider: z.string(),
  account_ref: z.string().nullable(),
  status: z
    .enum([
      "connected",
      "request_sent",
      "token_expired",
      "access_removed",
      "payment_issue",
      "disconnected",
    ])
    .nullable(),
  secret_ref: z.string().nullable(),
  token_expires_at: z.string().nullable(),
  last_ok_at: z.string().nullable(),
  last_error: z.string().nullable(),
});
export type Connection = z.infer<typeof connectionSchema>;

export const healthSchema = z.object({
  connection_id: z.string(),
  token_stored: z.boolean(),
  stale_since: z.string().nullable(),
});
export type Health = z.infer<typeof healthSchema>;

export type Tone = "ok" | "attention" | "critical" | "neutral";

/** The one line a card leads with. A source that never synced is "Not connected", never a zero (G-10). */
export function connectionState(
  source: Source,
  connection: Connection | null,
  health: Health | null,
): { label: string; tone: Tone } {
  if (connection === null) return { label: "Not connected", tone: "neutral" };
  if (source.vault && !connection.secret_ref)
    return { label: "Not connected", tone: "neutral" };
  if (source.vault && health !== null && !health.token_stored)
    return connection.last_ok_at
      ? { label: "Token missing", tone: "critical" }
      : { label: "Not connected", tone: "neutral" };
  const status = connection.status ?? "request_sent";
  if (status === "request_sent")
    return { label: "Waiting for the first sync", tone: "attention" };
  if (status !== "connected")
    return {
      label: enumLabel("connection_status", status),
      tone: status === "disconnected" ? "neutral" : "critical",
    };
  if (health?.stale_since)
    return { label: "Data out of date", tone: "attention" };
  return { label: "Connected", tone: "ok" };
}

/** Whether a token is stored: all this page knows about it, besides its expiry. */
export function tokenText(
  source: Source,
  connection: Connection,
  health: Health | null,
): string {
  if (!source.vault) return "Kept in the server settings";
  if (!connection.secret_ref) return "Not stored";
  if (health === null) return "Could not be checked";
  return health.token_stored ? "Stored" : "Not stored yet";
}

const DAY = 86_400_000;

export function expiryState(
  expiresAt: string | null,
  now: Date,
): "none" | "expired" | "soon" | "later" {
  if (expiresAt === null) return "none";
  const left = Date.parse(expiresAt) - now.getTime();
  return left <= 0 ? "expired" : left <= 14 * DAY ? "soon" : "later";
}

/** Short codes from sync_runs.error in plain words; the code itself when there are none. */
export function errorText(code: string): string {
  if (code === "token_missing") return "No token is stored";
  if (code === "lease_expired") return "The run stopped before it finished";
  if (code === "time_limit") return "Out of time, the next run goes on";
  if (code === "rate_limited" || code === "http_429")
    return "The provider asked us to slow down";
  if (code === "http_401") return "The token was refused";
  if (code === "http_403") return "No access to an account";
  if (/^http_5\d\d$/.test(code)) return "The provider had an error";
  if (code === "timeout" || code === "network")
    return "The provider did not answer";
  if (code === "unusable_rows") return "Some records could not be used";
  return `Error ${code}`;
}

/** The same rules as private.guard_integration_connections; the database checks again. */
export const SECRET_NAME = /^integ_[a-z0-9_]{2,50}$/;

const blankToNull = (value: string) => (value === "" ? null : value);

export const connectionEditSchema = z.object({
  provider: z.enum(
    SOURCES.filter((s) => s.vault).map((s) => s.provider) as [
      Provider,
      ...Provider[],
    ],
  ),
  id: z.uuid().nullable(),
  accountRef: z
    .string()
    .trim()
    .max(64)
    .regex(/^[A-Za-z0-9 ._@+:-]*$/)
    .refine((v) => v.includes("@") || !/[A-Za-z0-9_-]{30,}/.test(v))
    .transform(blankToNull),
  secretRef: z.string().trim().regex(SECRET_NAME),
  /** YYYY-MM-DD, or "" for a token that does not expire. */
  expiresOn: z
    .union([z.literal(""), z.iso.date()])
    .transform((v) => (v === "" ? null : `${v}T23:59:59+05:30`)),
});
export type ConnectionEdit = z.input<typeof connectionEditSchema>;

/** What is wrong with the form, in words that never repeat what was typed. */
export function editProblem(input: unknown): string | null {
  const parsed = connectionEditSchema.safeParse(input);
  if (parsed.success) return null;
  const field = parsed.error.issues[0]?.path[0];
  if (field === "secretRef")
    return "The Vault name starts with integ_, then small letters, digits or _. Never paste the token itself here.";
  if (field === "accountRef")
    return "The account is an ID or an address, up to 64 characters. Never paste a token or a password here.";
  if (field === "expiresOn") return "The expiry date is not valid.";
  return "Some values are not valid. Check the form and try again.";
}
