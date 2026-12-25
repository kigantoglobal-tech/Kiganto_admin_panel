import type { Metadata } from "next";
import Link from "next/link";
import { z } from "zod";
import { ErrorState } from "@/components/data/ErrorState";
import { NoAccess } from "@/components/data/NoAccess";
import { buttonVariants } from "@/components/ui/button";
import { requireMe } from "@/lib/auth/require-me";
import { createClient } from "@/lib/supabase/server";
import { SourceCard } from "./_components/SourceCard";
import {
  CONNECTION_COLUMNS,
  connectionSchema,
  healthSchema,
  integrationsAccess,
  SOURCES,
} from "./_lib/integrations";

export const metadata: Metadata = { title: "Integrations · Kiganto OS" };

/**
 * /admin/integrations (P3-T01, docs/08): the company's connections and their
 * health. Reads integration_connections as the person (RLS) and
 * integration_health() for the two things the table cannot say: whether a
 * token is stored, and since when the data is late. No token reaches this
 * page or this server.
 */
export default async function IntegrationsPage() {
  const me = await requireMe();
  const access = integrationsAccess(me.role);
  if (access === "none") {
    const readsRuns = me.role === "business_head";
    return (
      <div className="flex flex-col gap-6">
        <h1 className="text-2xl font-semibold">Integrations</h1>
        <NoAccess
          actions={
            <Link
              href={readsRuns ? "/admin/sync-runs" : "/"}
              className={buttonVariants({ variant: "outline" })}
            >
              {readsRuns ? "Open sync runs" : "Go to home"}
            </Link>
          }
        >
          Connections are set up by the Portal Admin and read by the Founder.
        </NoAccess>
      </div>
    );
  }

  const supabase = await createClient();
  const [rows, health] = await Promise.all([
    supabase
      .from("integration_connections")
      .select(CONNECTION_COLUMNS)
      .order("created_at"),
    supabase.rpc("integration_health"),
  ]);
  if (rows.error || health.error)
    console.warn(
      `[integrations] read: ${rows.error?.code ?? health.error?.code ?? "no code"}`,
    );
  const connections = z.array(connectionSchema).safeParse(rows.data);
  const states = z.array(healthSchema).safeParse(health.data);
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
      {rows.error || !connections.success ? (
        <ErrorState description="The connections could not be loaded. Nothing was changed. Try again in a moment." />
      ) : (
        <ul className="grid gap-4 lg:grid-cols-2" aria-label="Sources">
          {SOURCES.flatMap((source) => {
            const own = connections.data.filter(
              (row) => row.provider === source.provider,
            );
            return (own.length > 0 ? own : [null]).map((connection) => (
              <SourceCard
                key={connection?.id ?? source.provider}
                source={source}
                connection={connection}
                health={
                  (states.success &&
                    states.data.find(
                      (row) => row.connection_id === connection?.id,
                    )) ||
                  null
                }
                canWrite={access === "write"}
                now={now}
              />
            ));
          })}
        </ul>
      )}
    </div>
  );
}
