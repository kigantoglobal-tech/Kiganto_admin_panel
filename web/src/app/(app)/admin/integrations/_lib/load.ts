import { z } from "zod";
import { requireMe } from "@/lib/auth/require-me";
import { createClient } from "@/lib/supabase/server";
import {
  type Connection,
  CONNECTION_COLUMNS,
  connectionSchema,
  type Health,
  healthSchema,
} from "./integrations";

export interface IntegrationsData {
  /** null: could not be read. */
  connections: Connection[] | null;
  health: Health[] | null;
}

/**
 * What /admin/integrations and the Portal Admin's home both show, read as the
 * person: integration_connections (RLS) and integration_health() for what the
 * table cannot say: whether a token is stored (never the token), since when
 * the data is late, and whether the last run failed.
 */
export async function loadIntegrations(): Promise<IntegrationsData> {
  await requireMe();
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
      `[integrations] read: ${rows.error?.code || health.error?.code || "no code"}`,
    );
  const connections = z.array(connectionSchema).safeParse(rows.data);
  const states = z.array(healthSchema).safeParse(health.data);
  return {
    connections: !rows.error && connections.success ? connections.data : null,
    health: !health.error && states.success ? states.data : null,
  };
}
