import type { Metadata } from "next";
import Link from "next/link";
import { Chip } from "@/components/data/Chip";
import { CardGrid } from "@/components/data/Cols";
import { NoAccess } from "@/components/data/NoAccess";
import { Page, PageHead } from "@/components/data/Page";
import { ScrollRegion } from "@/components/data/ScrollRegion";
import { Card, Section } from "@/components/data/Section";
import { buttonVariants } from "@/components/ui/button";
import { requireMe } from "@/lib/auth/require-me";
import { type AppRole, roleLabel } from "@/lib/enums";
import { cn } from "@/lib/utils";
import { loadRoleKpis } from "./_lib/data";
import { cellOf, COLUMNS, MATRIX, NONE, WORDS } from "./_lib/matrix";
import {
  byDepartment,
  FOR_EVERYBODY,
  pagesOf,
  ROLE_WORDS,
  rolesAccess,
} from "./_lib/roles";

export const metadata: Metadata = {
  title: "Roles and visibility · Kiganto OS",
};

const LINK = "text-link underline underline-offset-4";

/**
 * /admin/roles (P:1486, docs/09 §4): who may see and do what, in plain words,
 * for the Founder and the Business Head. It is only read: a role is changed
 * under Access mapping, what a new person gets under Role profiles, and the
 * rules themselves with a release. The words are of docs/04 (see _lib/matrix).
 */
export default async function RolesPage() {
  const me = await requireMe();
  if (!rolesAccess(me.role))
    return (
      <Page>
        <PageHead
          title="Roles and visibility"
          lede="Who may see and do what in the panel."
        />
        <NoAccess
          actions={
            <Link href="/" className={buttonVariants({ variant: "outline" })}>
              Go to home
            </Link>
          }
        >
          This page is read by the Founder and the Business Head. What you can
          open yourself is on{" "}
          <Link href="/settings/access" className={LINK}>
            My access
          </Link>
          .
        </NoAccess>
      </Page>
    );
  const kpis = await loadRoleKpis();
  return (
    <Page>
      <PageHead
        title="Roles and visibility"
        lede="Who may see and do what. A role comes from the person's record, never from the wording of their email. Your column is highlighted. This page is only read."
      >
        <p className="text-muted-foreground text-[13px]">
          Change somebody&apos;s role under{" "}
          <Link href="/admin/people-roles" className={LINK}>
            Access mapping
          </Link>
          , and what a new person in a role gets under{" "}
          <Link href="/admin/role-profiles" className={LINK}>
            Role profiles
          </Link>
          .
        </p>
      </PageHead>
      <Section
        id="matrix"
        title="What each role sees and changes"
        lede="“Their area” is the brands, department or branches of the role: its card below says which."
        card={false}
      >
        <Matrix mine={me.role} />
      </Section>
      <Section id="everybody" title="The same for everybody">
        <ul className="flex list-disc flex-col gap-1.5 pl-5 text-sm">
          {FOR_EVERYBODY.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      </Section>
      <Section
        id="roles"
        title="Every role: what it does and what its overview shows"
        card={false}
      >
        <CardGrid label="Roles" size="wide">
          {COLUMNS.map((role) => (
            <RoleCard
              key={role}
              role={role}
              mine={role === me.role}
              kpis={kpis === null ? null : (kpis.get(role) ?? [])}
            />
          ))}
        </CardGrid>
      </Section>
    </Page>
  );
}

function Matrix({ mine }: { mine: AppRole }) {
  return (
    <ScrollRegion
      label="Who sees and changes what"
      className="bg-card rounded-xl border"
    >
      <table aria-label="Data areas by role" className="min-w-max">
        <thead>
          <tr>
            <th scope="col" className="bg-card md:sticky md:left-0 md:z-10">
              Data area
            </th>
            {COLUMNS.map((role) => (
              <th
                key={role}
                scope="col"
                data-role={role}
                className={cn(
                  "min-w-32",
                  role === mine && "bg-selected text-foreground",
                )}
              >
                {roleLabel(role)}
                {role === mine ? (
                  <span className="text-link block text-xs">You</span>
                ) : null}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {MATRIX.map((row) => (
            <tr key={row.module} data-module={row.module}>
              <th
                scope="row"
                className="bg-card w-64 max-w-64 min-w-48 text-left align-top font-normal whitespace-normal md:sticky md:left-0 md:z-10"
              >
                <span className="text-foreground block text-sm font-medium">
                  {row.name}
                </span>
                {row.note ? (
                  <span className="text-muted-foreground mt-0.5 block text-xs">
                    {row.note}
                  </span>
                ) : null}
              </th>
              {COLUMNS.map((role) => {
                const cell = cellOf(row, role);
                return (
                  <td
                    key={role}
                    data-cell={role}
                    className={cn(
                      "max-w-44 align-top text-[13px] whitespace-normal",
                      role === mine && "bg-selected",
                      cell.startsWith("RW") && "font-medium",
                      cell === NONE && "text-muted-foreground",
                    )}
                  >
                    {cell === NONE ? (
                      <>
                        <span aria-hidden="true">{NONE}</span>
                        <span className="sr-only">{WORDS[NONE]}</span>
                      </>
                    ) : (
                      WORDS[cell]
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </ScrollRegion>
  );
}

function RoleCard({
  role,
  mine,
  kpis,
}: {
  role: AppRole;
  mine: boolean;
  /** Null: could not be read. */
  kpis: readonly string[] | null;
}) {
  const words = ROLE_WORDS[role];
  const facts: [string, string][] = [
    ["What they do", words.does],
    ["What they see", words.sees],
    ["What they may do", words.may],
    ["Their overview shows", words.home],
    [
      "Pages in their menu",
      `${pagesOf(role).join(", ")}${byDepartment(role) ? ", and the page of their own department" : ""}`,
    ],
    [
      "KPIs",
      kpis === null
        ? "Could not be loaded. Try again in a moment."
        : kpis.length === 0
          ? "None of its own"
          : `${kpis.join(", ")}${role === "team_lead" ? ", and those of the department" : ""}`,
    ],
  ];
  return (
    <section aria-labelledby={`role-${role}`} data-role-card={role}>
      <Card className={cn("h-full", mine && "border-primary")}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 id={`role-${role}`} className="text-lg font-semibold">
            {roleLabel(role)}
          </h3>
          {mine ? <Chip tone="info">Your role</Chip> : null}
        </div>
        <dl className="flex flex-col gap-2.5 text-sm">
          {facts.map(([label, value]) => (
            <div key={label}>
              <dt className="text-muted-foreground text-[13px]">{label}</dt>
              <dd className="wrap-anywhere">{value}</dd>
            </div>
          ))}
        </dl>
      </Card>
    </section>
  );
}
