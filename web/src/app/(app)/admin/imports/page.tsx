import type { Metadata } from "next";
import Link from "next/link";
import { NoAccess } from "@/components/data/NoAccess";
import { buttonVariants } from "@/components/ui/button";
import { requireMe } from "@/lib/auth/require-me";
import { ImportsWorkspace } from "./_components/ImportsWorkspace";
import { importsAccess, readsEveryImport } from "./_lib/access";
import type { Template } from "./_lib/contract";
import { loadHistory } from "./_lib/history";
import { loadTemplates } from "./_lib/import-api";

export const metadata: Metadata = { title: "Imports · Kiganto OS" };

/**
 * /admin/imports (BUILD_PLAN P1-T18, docs/04 §3, docs/07 "Import").
 *
 * - requireMe() first, as on every page under (app).
 * - Roles outside docs/04 §3's imports row get the no-access panel. That is
 *   a convenience: RLS decides every read and write (G-04).
 * - The sheets offered are the ones GET /import/templates marks may_upload
 *   for this person (Portal Admin every sheet; Finance invoices,
 *   payments and people_costs; HR people, people_private, people_costs
 *   and holidays; P1-T24: the Digital Marketing Head, the Operations Head,
 *   the Head of Sales, the Account Manager and the Team Lead brands and
 *   brand_members; P5: the Head of Sales contracts and contract_services;
 *   P2-T11: the Founder and the Business Head every sheet but
 *   people_private). Every row is written as the person, so each loads only
 *   the rows it may already write.
 * - The history is read as the person (RLS): their own imports, and every
 *   import for the Founder, the Business Head and the Portal Admin.
 */
export default async function ImportsPage() {
  const me = await requireMe();
  const access = importsAccess(me.role);

  if (access === "none") {
    return (
      <div className="flex flex-col gap-6">
        <h1 className="text-2xl font-semibold">Imports</h1>
        <NoAccess
          actions={
            <Link href="/" className={buttonVariants({ variant: "outline" })}>
              Go to home
            </Link>
          }
        >
          Imports are for HR (people and staff costs), Finance (invoices,
          payments and staff costs), the leads and heads (brands and brand
          members), the Founder, the Business Head and the Portal Admin. Ask the
          Portal Admin if you need records loaded.
        </NoAccess>
      </div>
    );
  }

  const [templates, history] = await Promise.all([
    access === "upload"
      ? loadTemplates()
      : Promise.resolve<Template[] | null>([]),
    loadHistory(),
  ]);
  const sheets =
    templates === null ? null : templates.filter((item) => item.may_upload);

  return (
    <ImportsWorkspace
      access={access}
      sheets={sheets}
      history={history}
      meId={me.person.id}
      everyImport={readsEveryImport(me.role)}
      now={new Date().toISOString()}
    />
  );
}
