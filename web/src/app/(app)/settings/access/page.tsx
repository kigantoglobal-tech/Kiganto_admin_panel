import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { Card } from "@/app/(app)/people/_components/PeopleParts";
import { Cols } from "@/components/data/Cols";
import { ErrorState } from "@/components/data/ErrorState";
import { Page, PageHead } from "@/components/data/Page";
import { requireMe } from "@/lib/auth/require-me";
import { roleLabel } from "@/lib/enums";
import { formatDate } from "@/lib/format";
import { createClient } from "@/lib/supabase/server";
import { worksForClients } from "@/lib/units";
import { inMenuOrder } from "@/lib/units";

export const metadata: Metadata = { title: "My access · Kiganto OS" };

type Grant = Awaited<ReturnType<typeof requireMe>>["grants"][number];

const TABLES = {
  unit: "business_units",
  department: "departments",
  brand: "brands",
  project: "projects_public",
} as const;

/**
 * My access (Get started "See which units you oversee"): my role, where I
 * belong, what I oversee, head or lead, and what was granted to me on top.
 * Read as the person; nothing is changed here (docs/02 F17: an access request
 * does that).
 */
export default async function MyAccessPage() {
  const me = await requireMe();
  const supabase = await createClient();
  const [overseen, units, departments, granted] = await Promise.all([
    me.role === "operations_head"
      ? supabase
          .from("business_units")
          .select("code, name")
          .not("active", "is", false)
          .order("sort")
      : null,
    supabase
      .from("business_units")
      .select("id, name")
      .eq("head_person_id", me.person.id)
      .order("sort"),
    supabase
      .from("departments")
      .select("id, code, name")
      .eq("lead_person_id", me.person.id),
    Promise.all(
      me.grants.map(async (grant) => {
        const { data } = await supabase
          .from(TABLES[grant.scope_type])
          .select("name")
          .eq("id", grant.scope_id)
          .maybeSingle();
        return { ...grant, name: data?.name ?? null };
      }),
    ),
  ]);
  const head = (
    <PageHead
      title="My access"
      lede="What you see in the panel comes from your role, from what you head or lead, and from what was granted to you."
    />
  );
  if (overseen?.error || units.error || departments.error)
    return (
      <Page>
        {head}
        <ErrorState description="Your access could not be loaded. Try again in a moment." />
      </Page>
    );
  const facts: [string, ReactNode][] = [
    ["Role", roleLabel(me.role)],
    ["Unit", me.unit.name],
    ["Department", me.department?.name ?? "No department"],
    ...(overseen?.data
      ? [
          [
            "Units you oversee, by role",
            names(overseen.data.filter((unit) => worksForClients(unit.code))),
          ] satisfies [string, ReactNode],
        ]
      : []),
    ["Units you head", names(units.data)],
    ["Departments you lead", names(inMenuOrder(departments.data ?? []))],
  ];
  return (
    <Page>
      {head}
      <Cols
        main={
          <Card id="my-place" title="Your place">
            <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
              {facts.map(([label, value]) => (
                <div key={label}>
                  <dt className="text-muted-foreground">{label}</dt>
                  <dd className="break-words">{value}</dd>
                </div>
              ))}
            </dl>
          </Card>
        }
        side={
          <Card id="my-grants" title="Granted to you">
            {granted.length === 0 ? (
              <p className="text-sm">Nothing on top of your role.</p>
            ) : (
              <ul className="flex flex-col gap-1 text-sm">
                {granted.map((grant) => (
                  <li key={grant.id}>
                    {grantText(grant)}
                    <span className="text-muted-foreground">
                      {grant.expires_at
                        ? `, until ${formatDate(grant.expires_at)}`
                        : ", with no end date"}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            <p className="max-w-prose text-sm">
              Missing something, or seeing too much? Your requests, and the way
              to ask for more, are on{" "}
              <Link
                href="/access-requests"
                className="text-link underline underline-offset-4"
              >
                Access requests
              </Link>
              .
            </p>
          </Card>
        }
      />
    </Page>
  );
}

function names(rows: readonly { name: string }[]): string {
  return rows.map((r) => r.name).join(", ") || "None";
}

function grantText(grant: Grant & { name: string | null }): string {
  const kind = grant.scope_type[0].toUpperCase() + grant.scope_type.slice(1);
  return grant.name ? `${kind}: ${grant.name}` : `A ${grant.scope_type}`;
}
