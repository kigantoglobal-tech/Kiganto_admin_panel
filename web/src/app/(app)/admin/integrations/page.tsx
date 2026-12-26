import type { Metadata } from "next";
import Link from "next/link";
import { ErrorState } from "@/components/data/ErrorState";
import { NoAccess } from "@/components/data/NoAccess";
import { buttonVariants } from "@/components/ui/button";
import { requireMe } from "@/lib/auth/require-me";
import { SourceCard } from "./_components/SourceCard";
import { integrationsAccess, SOURCES } from "./_lib/integrations";
import { loadIntegrations } from "./_lib/load";

export const metadata: Metadata = { title: "Integrations · Kiganto OS" };

/**
 * /admin/integrations (P3-T01, docs/08): the company's connections and their
 * health (_lib/load.ts). No token reaches this page or this server.
 */
export default async function IntegrationsPage() {
  const me = await requireMe();
  const access = integrationsAccess(me.role);
  if (access === "none") {
    return (
      <div className="flex flex-col gap-6">
        <h1 className="text-2xl font-semibold">Integrations</h1>
        <NoAccess
          actions={
            <Link href="/" className={buttonVariants({ variant: "outline" })}>
              Go to home
            </Link>
          }
        >
          Connections are set up by the Portal Admin, and read by the Founder
          and the Business Head.
        </NoAccess>
      </div>
    );
  }

  const { connections, health } = await loadIntegrations();
  const now = new Date();

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold">Integrations</h1>
        <p className="text-muted-foreground max-w-3xl text-sm">
          Where Kiganto OS reads data from. Client accounts are reached through
          partner or manager access only; we never ask a client for a password.
          Tokens are kept in Supabase Vault and are never shown here. Email and
          push are set up on the server.
        </p>
      </div>
      {connections !== null && health === null ? (
        <p role="status" className="text-status-attention text-sm">
          Which tokens are stored and how old the data is could not be checked.
          Try again in a moment.
        </p>
      ) : null}
      {connections === null ? (
        <ErrorState description="The connections could not be loaded. Nothing was changed. Try again in a moment." />
      ) : (
        <ul className="grid gap-4 lg:grid-cols-2" aria-label="Sources">
          {SOURCES.map((source) => {
            // One connection per provider (a unique index). The key stays the
            // same when it is first made, so the form keeps its message.
            const connection =
              connections.find((row) => row.provider === source.provider) ??
              null;
            return (
              <SourceCard
                key={source.provider}
                source={source}
                connection={connection}
                health={
                  health?.find((row) => row.connection_id === connection?.id) ??
                  null
                }
                canWrite={access === "write"}
                now={now}
              />
            );
          })}
        </ul>
      )}
    </div>
  );
}
