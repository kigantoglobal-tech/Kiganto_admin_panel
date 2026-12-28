import { Building2 } from "lucide-react";
import type { Metadata } from "next";
import { EmptyState } from "@/components/data/EmptyState";
import { ErrorState } from "@/components/data/ErrorState";
import { NoAccess } from "@/components/data/NoAccess";
import { Page, PageHead } from "@/components/data/Page";
import { loadDepartments } from "@/components/home/data";
import { DepartmentTable } from "@/components/home/DepartmentTable";
import { PageBar } from "@/components/layout/PageBar";
import { requireMe } from "@/lib/auth/require-me";
import type { AppRole } from "@/lib/enums";
import { Team } from "./_components/Team";

export const metadata: Metadata = { title: "Departments · Kiganto OS" };

/** docs/04 §2 "Departments". The database decides (private.home_departments): this only words the page. */
const ROLES: ReadonlySet<AppRole> = new Set([
  "founder",
  "business_head",
  "digital_marketing_head",
  "operations_head",
  "team_lead",
]);

/** More departments than this stand without their teams (P:1474). */
const WITH_TEAMS = 4;

/**
 * /departments (P:1471): the departments of the person's scope with their
 * lead, work, last update and health; for a few of them, and for a Team Lead,
 * the people too.
 */
export default async function DepartmentsPage() {
  const me = await requireMe();
  if (!ROLES.has(me.role))
    return (
      <Page>
        <PageHead
          title="Departments"
          lede="For those who lead one department or oversee several."
        />
        <NoAccess />
      </Page>
    );
  const lead = me.role === "team_lead";
  const rows = await loadDepartments();
  const now = new Date();
  const teams = rows && (lead || rows.length <= WITH_TEAMS) ? rows : [];
  return (
    <Page>
      <PageHead
        above={<PageBar pageKey="depts" />}
        title={
          lead
            ? rows?.length === 1
              ? `${rows[0].name} department`
              : "Your departments"
            : "Departments"
        }
        lede={
          lead
            ? "You are the head of this department. Every record here counts in its branch, for the Business Head and for the Founder."
            : "Each Team Lead owns their department. This page shows delivery, blockers and daily updates across your scope."
        }
      />
      {!rows ? (
        <ErrorState description="The departments could not be loaded. Try again in a moment." />
      ) : rows.length === 0 ? (
        <EmptyState title="No department in your scope" icon={Building2}>
          {lead
            ? "You are not named as the head of a department yet. The Business Head names the heads."
            : "Departments show here once they are set up."}
        </EmptyState>
      ) : lead ? null : (
        <div className="flex min-w-0 flex-col gap-3">
          <DepartmentTable rows={rows} now={now} />
        </div>
      )}
      {teams.map((department) => (
        <Team key={department.id} department={department} now={now} />
      ))}
    </Page>
  );
}
