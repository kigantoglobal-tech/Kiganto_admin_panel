import { z } from "zod";
import { type AppRole, enumLabel, type EnumValue } from "@/lib/enums";
import { isTop } from "@/lib/top";

/**
 * /admin/integrations (P3-T01, docs/04 §3, docs/08). The Portal Admin,
 * the Founder and the Business Head set connections up. UI only: RLS and the guard on the table decide (G-04).
 */
export type IntegrationsAccess = "write" | "none";

export function integrationsAccess(role: AppRole): IntegrationsAccess {
  if (role === "portal_admin" || isTop(role)) return "write";
  return "none";
}

export type Provider = EnumValue<"provider">;

export type AccountKind = "number" | "address";

export interface Source {
  provider: Provider;
  /** What the panel reads from it. */
  reads: string;
  /** What account_ref holds. */
  accountLabel: string;
  /**
   * How the provider writes an account. null: not known, so there is no box for
   * it and the database refuses a value (a password would fit any free text).
   */
  account: AccountKind | null;
  /** False: its token is in the server's own settings, not under a Vault name. */
  vault: boolean;
}

/** The company-level sources of docs/08. Email and push are set up on the server, not here. */
export const SOURCES: readonly Source[] = [
  {
    provider: "meta",
    reads: "Ad accounts, campaigns and results; Instagram and Facebook pages",
    accountLabel: "Business Manager ID",
    account: "number",
    vault: true,
  },
  {
    provider: "google_ads",
    reads: "Ad accounts, campaigns and results",
    accountLabel: "Manager account ID",
    account: "number",
    vault: true,
  },
  {
    provider: "ga4",
    reads: "Website sessions and key events",
    accountLabel: "Service account address",
    account: "address",
    vault: true,
  },
  {
    provider: "search_console",
    reads: "Search clicks, impressions and positions",
    accountLabel: "Service account address",
    account: "address",
    vault: true,
  },
  {
    // P5 sheets (Q-49): which sheets are read stands on /admin/google-sheets.
    provider: "google_sheets",
    reads:
      "What the team writes in its connected sheets; the panel's changes go back",
    accountLabel: "Service account address",
    account: "address",
    vault: true,
  },
  {
    provider: "youtube",
    reads: "Channel views and subscribers",
    accountLabel: "Google account",
    account: "address",
    vault: true,
  },
  {
    provider: "linkedin",
    reads: "Page followers and post results",
    accountLabel: "Organisation ID",
    account: "number",
    vault: true,
  },
  {
    // P3-T09, TODO(Q-27): the one source that sends (template messages) and reads nothing.
    provider: "whatsapp",
    reads: "Nothing: it sends the daily client report to contacts who agreed",
    accountLabel: "Phone number ID",
    account: "number",
    vault: true,
  },
  {
    provider: "google_calendar",
    reads: "Meetings, answers and busy times",
    accountLabel: "Service account address",
    account: "address",
    vault: false,
  },
  {
    provider: "kiganto_crm",
    reads: "Leads",
    accountLabel: "Account",
    // TODO(Q-07): what an account looks like there.
    account: null,
    vault: true,
  },
  {
    provider: "finance_invoice",
    reads: "Invoices and payments",
    accountLabel: "Account",
    // TODO(Q-08): what an account looks like there.
    account: null,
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
  last_run_failed: z.boolean(),
  /** False: some account is unread since the last good sync. */
  all_read: z.boolean(),
});
export type Health = z.infer<typeof healthSchema>;

export type Tone = "ok" | "attention" | "critical" | "neutral";

/**
 * The one line a card leads with, in the order of what matters most: no
 * connection, no token, access lost, late, not known, failing, waiting. A
 * source that never synced is "Not connected", never a zero (G-10). Late says
 * the same as the integration_stale alert, which links here.
 */
export function connectionState(
  source: Source,
  connection: Connection | null,
  health: Health | null,
): { label: string; tone: Tone } {
  if (connection === null || (source.vault && !connection.secret_ref))
    return { label: "Not connected", tone: "neutral" };
  if (source.vault && health !== null && !health.token_stored)
    return connection.last_ok_at
      ? { label: "Token missing", tone: "critical" }
      : { label: "Not connected", tone: "neutral" };
  const status = connection.status ?? "request_sent";
  if (status !== "connected" && status !== "request_sent")
    return {
      label: enumLabel("connection_status", status),
      tone: status === "disconnected" ? "neutral" : "critical",
    };
  if (health === null) return { label: "Health not known", tone: "attention" };
  if (health.stale_since)
    return { label: "Data out of date", tone: "attention" };
  if (health.last_run_failed)
    return { label: "Last sync failed", tone: "attention" };
  if (!health.all_read)
    return { label: "Not every account is read yet", tone: "attention" };
  if (status === "request_sent")
    return { label: "Waiting for the first sync", tone: "attention" };
  if (connection.last_error === "no_accounts")
    return { label: "No accounts to read", tone: "attention" };
  return { label: "Connected", tone: "ok" };
}

/** What to do next about a card's state; null when nothing is needed here. */
export function nextStep(
  source: Source,
  connection: Connection | null,
  health: Health | null,
): string | null {
  if (!source.vault || !connection?.secret_ref) return null;
  if (health !== null && !health.token_stored)
    return `Add the token in Supabase Vault under the name ${connection.secret_ref}.`;
  if (connection.status === "token_expired")
    return `Make a new token at the provider and put it in Supabase Vault under the same name, ${connection.secret_ref}. The next sync uses it.`;
  if (connection.status === "access_removed")
    return "Ask for access to the account again, at the provider.";
  return null;
}

/** The home tile: how many sources need someone, from the same states as the cards. */
export function healthSummary(
  connections: readonly Connection[],
  health: readonly Health[] | null,
): { text: string; tone: Tone; connected: number } {
  const states = SOURCES.map((source) => {
    const connection =
      connections.find((row) => row.provider === source.provider) ?? null;
    return connectionState(
      source,
      connection,
      health?.find((row) => row.connection_id === connection?.id) ?? null,
    );
  }).filter((state) => state.tone !== "neutral");
  const wrong = states.filter((state) => state.tone !== "ok");
  if (states.length === 0)
    return { text: "Not connected", tone: "neutral", connected: 0 };
  return {
    text:
      wrong.length === 0
        ? "All working"
        : wrong.length === 1
          ? "1 needs attention"
          : `${wrong.length} need attention`,
    tone: wrong.some((state) => state.tone === "critical")
      ? "critical"
      : wrong.length > 0
        ? "attention"
        : "ok",
    connected: states.length,
  };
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

const ERRORS: Readonly<Record<string, string>> = {
  token_missing: "No token is stored",
  token_changed: "The connection was changed during the run",
  lease_expired: "The run stopped before it finished",
  time_limit: "Out of time, the next run goes on",
  rate_limited: "The provider asked us to slow down",
  http_429: "The provider asked us to slow down",
  http_401: "The token was refused",
  "graph.190": "The token was refused",
  http_403: "No access to an account",
  timeout: "The provider did not answer",
  network: "The provider did not answer",
  no_accounts: "There is no account to read yet",
  unusable_rows: "Some records could not be used",
  too_large: "The provider's answer was too large",
  bad_json: "The provider's answer could not be read",
  page_repeats: "The provider sent the same pages again",
  too_many_pages: "An account has more pages than one sync may read",
  connector_error: "A fault in our sync. Tell the developer",
  internal_error: "A fault in our sync. Tell the developer",
  unsafe_cursor: "A fault in our sync. Tell the developer",
  not_https: "A fault in our sync. Tell the developer",
  host_not_allowed: "A fault in our sync. Tell the developer",
  unspecified_error: "A problem without a known cause",
  not_configured: "Not set up on the server",
};

/** Short codes from sync_runs.error in plain words; the code itself when there are none. */
export function errorText(code: string): string {
  if (Object.hasOwn(ERRORS, code)) return ERRORS[code];
  if (/^http_5\d\d$/.test(code)) return "The provider had an error";
  if (/^(graph|google|youtube|linkedin)\.\d+$/.test(code))
    return "The provider refused the request";
  return `Error ${code}`;
}

/** The same rules as private.guard_integration_connections; the database checks again. */
const ACCOUNTS: Readonly<Record<AccountKind, RegExp>> = {
  number: /^[0-9][0-9-]{3,24}$/,
  address:
    /^(?=.{1,120}$)[A-Za-z0-9][A-Za-z0-9._%+-]{0,63}@([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/,
};
const ACCOUNT_WORDS: Readonly<Record<AccountKind, string>> = {
  number: "The account is a number: digits and dashes.",
  address: "The account is an email address.",
};

/** integ_<provider>, or integ_<provider>_ and more: a token is used for its own provider only. */
function secretNameOk(provider: string, name: string): boolean {
  return (
    /^integ_[a-z0-9_]{2,50}$/.test(name) &&
    (name === `integ_${provider}` || name.startsWith(`integ_${provider}_`))
  );
}

const sourceOf = (provider: unknown) =>
  SOURCES.find((source) => source.provider === provider);

const blankToNull = (value: string) => (value === "" ? null : value);

export const connectionEditSchema = z
  .object({
    provider: z.enum(
      SOURCES.filter((s) => s.vault).map((s) => s.provider) as [
        Provider,
        ...Provider[],
      ],
    ),
    id: z.uuid().nullable(),
    accountRef: z.string().trim().max(120).transform(blankToNull),
    secretRef: z.string().trim().max(60),
    /** YYYY-MM-DD, or "" for a token that does not expire. */
    expiresOn: z
      .union([z.literal(""), z.iso.date()])
      .transform((v) => (v === "" ? null : `${v}T23:59:59+05:30`)),
  })
  .superRefine((edit, ctx) => {
    const kind = sourceOf(edit.provider)?.account ?? null;
    if (
      edit.accountRef !== null &&
      (kind === null || !ACCOUNTS[kind].test(edit.accountRef))
    )
      ctx.addIssue({ code: "custom", path: ["accountRef"] });
    if (!secretNameOk(edit.provider, edit.secretRef))
      ctx.addIssue({ code: "custom", path: ["secretRef"] });
  });
export type ConnectionEdit = z.input<typeof connectionEditSchema>;

/** What is wrong with the form, in words that never repeat what was typed. */
export function editProblem(input: unknown): string | null {
  const parsed = connectionEditSchema.safeParse(input);
  if (parsed.success) return null;
  const field = parsed.error.issues[0]?.path[0];
  const source = sourceOf((input as { provider?: unknown } | null)?.provider);
  if (field === "secretRef" && source)
    return `The Vault name is integ_${source.provider}, or integ_${source.provider}_ and then small letters, digits or _. Never paste the token itself here.`;
  if (field === "accountRef" && source)
    return `${source.account ? ACCOUNT_WORDS[source.account] : "This source takes no account yet."} Never paste a token or a password here.`;
  if (field === "expiresOn") return "The expiry date is not valid.";
  return "Some values are not valid. Check the form and try again.";
}
