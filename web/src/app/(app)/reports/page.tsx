import { FileChartColumn } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { pickMonth } from "@/app/(app)/billing/_lib/model";
import {
  istToday,
  one,
  type SearchParams,
  UUID,
} from "@/app/(app)/decisions/_lib/registers";
import { INPUT } from "@/app/(app)/tasks/_components/fieldStyle";
import { loadAlertBadges } from "@/app/(app)/tasks/_shared/alert-badges";
import { EmptyState } from "@/components/data/EmptyState";
import { ErrorState } from "@/components/data/ErrorState";
import { NoAccess } from "@/components/data/NoAccess";
import { PageHead } from "@/components/data/Page";
import { Button, buttonVariants } from "@/components/ui/button";
import { requireMe } from "@/lib/auth/require-me";
import { cn } from "@/lib/utils";
import { ReportTable } from "./_components/ReportTable";
import { loadReportBrands, loadReports, REPORT_LIMIT } from "./_lib/data";
import {
  KIND_FILTERS,
  opensReports,
  type ReportKind,
  STATE_FILTERS,
  firstDailyWords,
} from "./_lib/model";

export const metadata: Metadata = { title: "Client reports · Kiganto OS" };

/**
 * /reports (docs/02 F15, docs/09 §4): what clients get, due and sent, by
 * brand, month and state. RLS decides every row: an Account Manager sees
 * their own brands', the Digital Marketing Head the Agency's.
 */
export default async function ReportsPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const me = await requireMe();
  if (!opensReports(me.role))
    return (
      <div className="flex flex-col gap-6">
        <h1 className="text-2xl font-semibold">Client reports</h1>
        <NoAccess
          actions={
            <Link href="/" className={buttonVariants({ variant: "outline" })}>
              Go to home
            </Link>
          }
        >
          This list is for the Account Managers, the Digital Marketing Head, the
          Business Head and the Founder. The reports of a brand you work on are
          on its own page, under Reports.
        </NoAccess>
      </div>
    );
  const params = await searchParams;
  const today = istToday();
  const asked = one(params.month);
  const month = asked ? pickMonth(asked, today) : "";
  const kind =
    KIND_FILTERS.find((k) => k.value === one(params.kind))?.value ?? "";
  const state =
    STATE_FILTERS.find((s) => s.value === one(params.state)) ??
    STATE_FILTERS[0];
  const brandParam = one(params.brand) ?? "";
  const brand = UUID.test(brandParam) ? brandParam : "";
  const [load, brands] = await Promise.all([
    loadReports({
      brandId: brand || undefined,
      month: month || undefined,
      kind: (kind || undefined) as ReportKind | undefined,
      statuses: state.value ? state.statuses : undefined,
    }),
    loadReportBrands(),
  ]);
  const filtered = Boolean(brand || month || kind || state.value);
  return (
    <div className="flex flex-col gap-9">
      <PageHead
        title="Client reports"
        lede="The daily report goes out by itself. Once a month you write what the numbers mean, approve the report and send it by the 5th."
      />
      <div className="flex min-w-0 flex-col gap-5">
        <form
          method="get"
          aria-label="Filter the reports"
          className="flex flex-wrap items-end gap-3"
        >
          <Field label="Brand" name="brand">
            <select
              id="filter-brand"
              name="brand"
              defaultValue={brand}
              className={cn(INPUT, "max-w-full sm:max-w-64")}
            >
              <option value="">All brands</option>
              {brands.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Month" name="month">
            <input
              id="filter-month"
              type="month"
              name="month"
              defaultValue={month}
              className={INPUT}
            />
          </Field>
          <Field label="Report" name="kind">
            <select
              id="filter-kind"
              name="kind"
              defaultValue={kind}
              className={INPUT}
            >
              {KIND_FILTERS.map((k) => (
                <option key={k.value} value={k.value}>
                  {k.label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="State" name="state">
            <select
              id="filter-state"
              name="state"
              defaultValue={state.value}
              className={INPUT}
            >
              {STATE_FILTERS.map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </select>
          </Field>
          <Button type="submit" variant="outline">
            Show
          </Button>
          {filtered ? (
            <Link
              href="/reports"
              className="text-link py-2 text-sm font-medium underline underline-offset-4"
            >
              Clear
            </Link>
          ) : null}
        </form>
        {load === null ? (
          <ErrorState description="The reports could not be loaded. Try again in a moment." />
        ) : load.rows.length === 0 ? (
          <EmptyState
            title={filtered ? "No report matches" : "No client report yet"}
            icon={FileChartColumn}
          >
            {filtered
              ? "Choose another brand, month or state."
              : `A monthly draft opens on the 1st for every client brand. A daily report starts once a contact is ticked for it on the brand page. ${firstDailyWords(null)}`}
          </EmptyState>
        ) : (
          <>
            {load.cut ? (
              <p className="text-muted-foreground text-sm" role="status">
                Only the newest {REPORT_LIMIT} are shown. Choose a month for
                older ones.
              </p>
            ) : null}
            <ReportTable
              rows={load.rows}
              alerts={await loadAlertBadges(
                "client_report",
                load.rows.map((r) => r.id),
              )}
              now={new Date()}
              caption="Client reports, the latest due first"
            />
          </>
        )}
      </div>
    </div>
  );
}

function Field({
  label,
  name,
  children,
}: {
  label: string;
  name: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex max-w-full min-w-0 flex-col gap-1">
      <label htmlFor={`filter-${name}`} className="text-sm font-medium">
        {label}
      </label>
      {children}
    </div>
  );
}
