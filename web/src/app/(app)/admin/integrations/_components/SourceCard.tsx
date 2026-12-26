import Link from "next/link";
import { enumLabel } from "@/lib/enums";
import { formatDate, formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import {
  type Connection,
  connectionState,
  errorText,
  expiryState,
  type Health,
  nextStep,
  type Source,
  tokenText,
  type Tone,
} from "../_lib/integrations";
import { ConnectionForm } from "./ConnectionForm";

const TONES: Readonly<Record<Tone, string>> = {
  ok: "text-status-ok border-status-ok/40",
  attention: "text-status-attention border-status-attention/40",
  critical: "text-status-critical border-status-critical/40",
  neutral: "text-muted-foreground border-border",
};

/** One source: its state, whether a token is stored (never the token), and the last sync. */
export function SourceCard({
  source,
  connection,
  health,
  canWrite,
  now,
}: {
  source: Source;
  connection: Connection | null;
  health: Health | null;
  canWrite: boolean;
  now: Date;
}) {
  const name = enumLabel("provider", source.provider);
  const state = connectionState(source, connection, health);
  const step = nextStep(source, connection, health);
  const expiry = expiryState(connection?.token_expires_at ?? null, now);
  return (
    <li
      className="bg-card flex flex-col gap-3 rounded-xl border p-4"
      data-provider={source.provider}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h2 className="text-base font-semibold">{name}</h2>
        <span
          data-tone={state.tone}
          className={cn(
            "inline-flex h-5 items-center gap-1.5 rounded-full border px-2 text-xs font-medium",
            TONES[state.tone],
          )}
        >
          <span
            aria-hidden="true"
            className="size-1.5 rounded-full bg-current"
          />
          {state.label}
        </span>
      </div>
      <p className="text-muted-foreground text-sm">{source.reads}</p>
      {connection ? (
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
          {source.account ? (
            <>
              <dt className="text-muted-foreground">{source.accountLabel}</dt>
              <dd className="break-all">
                {connection.account_ref ?? "Not given"}
              </dd>
            </>
          ) : null}
          <dt className="text-muted-foreground">Token</dt>
          <dd>{tokenText(source, connection, health)}</dd>
          <dt className="text-muted-foreground">Token expires</dt>
          <dd
            className={cn(
              expiry === "expired" && "text-status-critical",
              expiry === "soon" && "text-status-attention",
            )}
          >
            {expiry === "expired" ? "Expired " : ""}
            {formatDate(connection.token_expires_at, {
              now,
              missing: "No date recorded",
            })}
          </dd>
          <dt className="text-muted-foreground">Last good sync</dt>
          <dd>
            {formatDateTime(connection.last_ok_at, {
              now,
              missing: "None yet",
            })}
          </dd>
          {health?.stale_since ? (
            <>
              <dt className="text-muted-foreground">Out of date since</dt>
              <dd className="text-status-attention">
                {formatDateTime(health.stale_since, { now })}
              </dd>
            </>
          ) : null}
          {connection.last_error ? (
            <>
              <dt className="text-muted-foreground">Last problem</dt>
              <dd>{errorText(connection.last_error)}</dd>
            </>
          ) : null}
        </dl>
      ) : null}
      {step ? <p className="text-sm break-words">{step}</p> : null}
      {connection ? (
        <Link
          href={`/admin/sync-runs?provider=${source.provider}`}
          className="text-link self-start text-sm underline-offset-4 hover:underline"
          aria-label={`Sync runs of ${name}`}
        >
          Sync runs
        </Link>
      ) : null}
      {canWrite && source.vault ? (
        <ConnectionForm source={source} name={name} connection={connection} />
      ) : null}
    </li>
  );
}
