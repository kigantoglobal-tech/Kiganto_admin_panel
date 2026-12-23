import type { Metadata } from "next";
import Link from "next/link";
import { ErrorState } from "@/components/data/ErrorState";
import { NoAccess } from "@/components/data/NoAccess";
import { buttonVariants } from "@/components/ui/button";
import { requireMe } from "@/lib/auth/require-me";
import { APP_ROLES, type AppRole, roleLabel } from "@/lib/enums";
import { createClient } from "@/lib/supabase/server";
import { cn } from "@/lib/utils";
import { RoleProfileEditor } from "./_components/RoleProfileEditor";
import {
  profileFromRow,
  ROLE_PROFILE_COLUMNS,
  roleProfilesAccess,
} from "./_lib/profile";

export const metadata: Metadata = { title: "Role profiles · Kiganto OS" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/**
 * /admin/role-profiles (P1-T20, docs/02 F27 "Editing what happens", docs/09
 * §4 /admin/*): what happens when someone joins or moves into a role: their
 * home layout, daily update and capacity defaults, KPI scorecard, get-started
 * steps and joiner checklist. Founder, Business Head and HR edit the setup;
 * the Portal Admin sets the home layout. Edits apply to the next joiner and
 * the next role change, with no code change.
 *
 * requireMe() first. The page only reads as the person; the database decides
 * every write (G-04).
 */
export default async function RoleProfilesPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const me = await requireMe();
  const access = roleProfilesAccess(me.role);
  if (access === "none") {
    return (
      <div className="flex flex-col gap-6">
        <h1 className="text-2xl font-semibold">Role profiles</h1>
        <NoAccess
          actions={
            <Link href="/" className={buttonVariants({ variant: "outline" })}>
              Go to home
            </Link>
          }
        >
          Role profiles are set by the Founder, the Business Head and HR, and
          the home layout by the Portal Admin.
        </NoAccess>
      </div>
    );
  }

  const params = await searchParams;
  const asked = Array.isArray(params.role) ? params.role[0] : params.role;
  const role: AppRole = (APP_ROLES as readonly string[]).includes(asked ?? "")
    ? (asked as AppRole)
    : "employee";

  const supabase = await createClient();
  const [profiles, kpis] = await Promise.all([
    supabase.from("role_profiles").select(ROLE_PROFILE_COLUMNS),
    supabase
      .from("kpi_definitions")
      .select("code, name, role, department_code")
      .order("code"),
  ]);

  const row = profiles.data?.find((entry) => entry.role === role);
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold">Role profiles</h1>
        <p className="text-muted-foreground text-sm">
          What a new person in a role gets: their home page, defaults, KPI
          scorecard, get-started steps and joiner checklist. A change applies to
          the next person who joins or moves into the role.
        </p>
      </div>
      <nav aria-label="Roles" className="flex flex-wrap gap-1.5">
        {APP_ROLES.map((item) => (
          <Link
            key={item}
            href={`/admin/role-profiles?role=${item}`}
            aria-current={item === role ? "page" : undefined}
            className={cn(
              "rounded-full border px-3 py-1 text-sm",
              item === role
                ? "bg-primary text-primary-foreground border-primary"
                : "hover:bg-muted",
            )}
          >
            {roleLabel(item)}
          </Link>
        ))}
      </nav>
      {profiles.error || kpis.error ? (
        <ErrorState description="The role profiles could not be loaded. Nothing was changed. Try again in a moment." />
      ) : row ? (
        <RoleProfileEditor
          key={role}
          access={access}
          profile={profileFromRow(row)}
          kpis={(kpis.data ?? []).map((kpi) => ({
            code: kpi.code,
            name: kpi.name,
            role: kpi.role,
            department_code: kpi.department_code,
          }))}
        />
      ) : (
        <p className="text-muted-foreground text-sm" data-empty="">
          No profile is set for {roleLabel(role)}. Profiles come from the seed;
          ask the Portal Admin.
        </p>
      )}
    </div>
  );
}
