import { cache } from "react";
import { z } from "zod";
import { getSupabaseEnv } from "@/lib/supabase/env";
import { createClient } from "@/lib/supabase/server";
import type { Database } from "@/types/database";

/**
 * The signed-in person, for Server Components, Server Actions and Route
 * Handlers (it imports the server client, so it never reaches the browser).
 *
 * It reads the database function public.me() (supabase/migrations/
 * *_13_auth_hook.sql), which returns only the caller's own row: the person
 * linked to this session through people.auth_user_id and not exited. So the
 * role is always people.role, never anything from the token (CLAUDE.md G-04),
 * and an exited person gets null at once, whatever their session cookie says.
 *
 * What the UI does with null (no access, sign out) is the app shell's choice
 * (P1-T08). This is a convenience read: RLS still decides every query.
 */

type PublicEnums = Database["public"]["Enums"];

/**
 * A tuple holding every value of the enum T: adding a value to the database
 * enum without adding it here is a type error, so the runtime check below can
 * never reject a valid row.
 */
function everyValueOf<T extends string>() {
  return <const L extends readonly [T, ...T[]]>(
    list: L & ([T] extends [L[number]] ? unknown : never),
  ): L => list;
}

const APP_ROLES = everyValueOf<PublicEnums["app_role"]>()([
  "founder",
  "business_head",
  "digital_marketing_head",
  "operations_head",
  "sales_head",
  "sales_exec",
  "sales_ops",
  "account_manager",
  "team_lead",
  "employee",
  "hr",
  "talent",
  "finance",
  "portal_admin",
]);

const EMPLOYMENT_STATUSES = everyValueOf<PublicEnums["employment_status"]>()([
  "onboarding",
  "active",
  "on_leave",
  "notice",
  "exited",
]);

const SCOPE_TYPES = everyValueOf<PublicEnums["scope_type"]>()([
  "unit",
  "department",
  "brand",
  "project",
]);

// Any 8-4-4-4-12 hex id: the seed uses fixed ids that are not strict v4 UUIDs.
const id = z.guid();
const place = z.object({ id, code: z.string(), name: z.string() });

/** The shape public.me() returns. Unknown keys are dropped. */
export const meSchema = z.object({
  person: z.object({
    id,
    work_email: z.string(),
    full_name: z.string(),
    display_name: z.string().nullable(),
    designation: z.string().nullable(),
    employment_status: z.enum(EMPLOYMENT_STATUSES),
    manager_id: id.nullable(),
    avatar_url: z.string().nullable(),
    first_sign_in_at: z.string().nullable(),
  }),
  role: z.enum(APP_ROLES),
  unit: place,
  department: place.nullable(),
  grants: z.array(
    z.object({
      id,
      scope_type: z.enum(SCOPE_TYPES),
      scope_id: id,
      expires_at: z.string().nullable(),
    }),
  ),
});

export type Me = z.infer<typeof meSchema>;
export type AppRole = Me["role"];

/** public.me() could not be read, or returned something unexpected. Not the same as "no person". */
export class MeUnavailableError extends Error {
  override name = "MeUnavailableError";
}

type ServerClient = Awaited<ReturnType<typeof createClient>>;

/**
 * The person for this client's session: null when there is no session, or
 * when the session belongs to no person (not linked, exited). Throws
 * MeUnavailableError when the database cannot answer.
 */
export async function loadMe(supabase: ServerClient): Promise<Me | null> {
  // No session: skip the call (public.me() is not granted to anon).
  const { data: session, error: sessionError } =
    await supabase.auth.getClaims();
  if (sessionError || typeof session?.claims?.sub !== "string") return null;

  const { data, error } = await supabase.rpc("me");
  if (error) {
    // The code only: PostgREST messages are not shown or logged in full.
    throw new MeUnavailableError(
      `public.me() failed (${error.code || "no code"}).`,
    );
  }
  if (data === null || data === undefined) return null;

  const parsed = meSchema.safeParse(data);
  if (!parsed.success) {
    throw new MeUnavailableError("public.me() returned an unexpected shape.");
  }
  return parsed.data;
}

/**
 * The signed-in person for this request, read once per request (React
 * cache). Null when sign-in is not set up, signed out, not linked or exited.
 */
export const getMe = cache(async (): Promise<Me | null> => {
  if (!getSupabaseEnv().configured) return null;
  return loadMe(await createClient());
});
