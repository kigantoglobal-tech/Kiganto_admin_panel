import { CalendarClock, Plus, Receipt } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import {
  istToday,
  one,
  type SearchParams,
} from "@/app/(app)/decisions/_lib/registers";
import { FilterLink } from "@/app/(app)/tasks/_components/BlockerHandoffNav";
import { EmptyState } from "@/components/data/EmptyState";
import { ErrorState } from "@/components/data/ErrorState";
import { PageHead } from "@/components/data/Page";
import { buttonVariants } from "@/components/ui/button";
import { requireMe } from "@/lib/auth/require-me";
import { InvoiceTable } from "./_components/InvoiceTable";
import { BillingNoAccess, CutNote, TotalLine } from "./_components/parts";
import { PaymentTable } from "./_components/PaymentTable";
import { RenewalTable } from "./_components/RenewalTable";
import { ToSend } from "./_components/ToSend";
import { billingAccess } from "./_lib/access";
import {
  BILLING_LIMIT,
  loadBillingAlerts,
  loadContracts,
  loadInvoices,
  loadLastReviews,
  loadMonthlyFees,
  loadPayments,
} from "./_lib/data";
import {
  balance,
  isOverdue,
  monthText,
  pickMonth,
  shiftMonth,
  totalOf,
} from "./_lib/model";

export const metadata: Metadata = { title: "Billing · Kiganto OS" };

const LEDE =
  "What each client owes: invoices to send this month, what is unpaid, what came in, and contracts that end soon.";

const TABS = [
  { id: "to-send", label: "To send" },
  { id: "unpaid", label: "Unpaid" },
  { id: "payments", label: "Payments received" },
  { id: "renewals", label: "Renewals" },
  { id: "all", label: "All invoices" },
] as const;

/**
 * /billing (docs/02 F20, docs/09 §4): invoices to send, unpaid, payments
 * received, renewals. Client brands only. RLS decides every row: Finance, the
 * Founder, the Business Head and the Head of Sales see every client's, an
 * Account Manager their own brands' (docs/04 §3).
 */
export default async function BillingPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const me = await requireMe();
  const access = billingAccess(me.role);
  if (access === "none")
    return (
      <div className="flex flex-col gap-6">
        <h1 className="text-2xl font-semibold">Billing</h1>
        <BillingNoAccess />
      </div>
    );
  const params = await searchParams;
  const tab = TABS.find((t) => t.id === one(params.tab))?.id ?? "to-send";
  const today = istToday();
  const month = pickMonth(one(params.month), today);

  return (
    <div className="flex flex-col gap-9">
      <PageHead
        title="Billing"
        lede={LEDE}
        actions={
          access === "write" ? (
            <>
              <Link
                href="/admin/imports"
                className={buttonVariants({ variant: "outline" })}
              >
                Import from CSV
              </Link>
              <Link href="/billing/new" className={buttonVariants()}>
                <Plus aria-hidden="true" />
                Add invoice
              </Link>
            </>
          ) : null
        }
      >
        <nav aria-label="Billing lists" className="flex flex-wrap gap-1">
          {TABS.map((t) => (
            <FilterLink
              key={t.id}
              href={t.id === "to-send" ? "/billing" : `/billing?tab=${t.id}`}
              active={t.id === tab}
            >
              {t.label}
            </FilterLink>
          ))}
        </nav>
      </PageHead>
      <div className="flex min-w-0 flex-col gap-5">
        {tab === "to-send" ? (
          <ToSend month={month} today={today} canWrite={access === "write"} />
        ) : tab === "payments" ? (
          <Payments month={month} />
        ) : tab === "renewals" ? (
          <Renewals today={today} />
        ) : (
          <Invoices tab={tab} today={today} />
        )}
      </div>
    </div>
  );
}

async function Invoices({
  tab,
  today,
}: {
  tab: "unpaid" | "all";
  today: string;
}) {
  const rows = await loadInvoices(tab);
  if (rows === null)
    return (
      <ErrorState description="The invoices could not be loaded. Try again in a moment." />
    );
  if (rows.length === 0)
    return (
      <EmptyState
        title={tab === "unpaid" ? "No unpaid invoices" : "No invoices yet"}
        icon={Receipt}
      >
        {tab === "unpaid"
          ? "Invoices marked sent show here until they are paid or voided."
          : "Invoices show here once Finance adds or imports them."}
      </EmptyState>
    );
  const alerts = await loadBillingAlerts(
    "invoice",
    rows.map((r) => r.id),
  );
  const cut = rows.length >= BILLING_LIMIT;
  return (
    <>
      {cut ? <CutNote limit={BILLING_LIMIT} /> : null}
      {tab === "unpaid" ? (
        <div className="flex flex-wrap gap-x-6 gap-y-1">
          <TotalLine
            label="Unpaid"
            total={totalOf(rows.map(balance))}
            cut={cut}
          />
          <TotalLine
            label="Of that, overdue"
            total={totalOf(
              rows.filter((r) => isOverdue(r, today)).map(balance),
            )}
            cut={cut}
          />
        </div>
      ) : null}
      <InvoiceTable
        rows={rows}
        alerts={alerts}
        today={today}
        caption={tab === "unpaid" ? "Unpaid invoices" : "All invoices"}
      />
    </>
  );
}

async function Payments({ month }: { month: string }) {
  const rows = await loadPayments(month, shiftMonth(month, 1));
  return (
    <section aria-labelledby="payments-heading" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="payments-heading" className="text-lg font-semibold">
          Payments received, {monthText(month)}
        </h2>
        <nav aria-label="Month" className="flex gap-3 text-sm">
          {[-1, 1].map((by) => (
            <Link
              key={by}
              href={`/billing?tab=payments&month=${shiftMonth(month, by)}`}
              className="text-link underline-offset-4 hover:underline"
            >
              {monthText(shiftMonth(month, by))}
            </Link>
          ))}
        </nav>
      </div>
      {rows === null ? (
        <ErrorState description="The payments could not be loaded. Try again in a moment." />
      ) : rows.length === 0 ? (
        <EmptyState
          title="No payment recorded this month"
          icon={Receipt}
          headingLevel={3}
        >
          Finance records a payment on its invoice, or imports payments.
        </EmptyState>
      ) : (
        <>
          <TotalLine
            label="Received"
            total={totalOf(rows.map((r) => r.amount))}
            cut={rows.length >= BILLING_LIMIT}
          />
          {rows.some((r) => r.tds) ? (
            <TotalLine
              label="TDS withheld, not received"
              total={totalOf(rows.map((r) => r.tds ?? 0))}
              cut={rows.length >= BILLING_LIMIT}
            />
          ) : null}
          {rows.length >= BILLING_LIMIT ? (
            <CutNote limit={BILLING_LIMIT} />
          ) : null}
          <PaymentTable rows={rows} caption="Payments received" />
        </>
      )}
    </section>
  );
}

async function Renewals({ today }: { today: string }) {
  const rows = await loadContracts();
  if (rows === null)
    return (
      <ErrorState description="The contracts could not be loaded. Try again in a moment." />
    );
  if (rows.length === 0)
    return (
      <EmptyState title="No active contracts" icon={CalendarClock}>
        Active client contracts show here, the soonest renewal first.
      </EmptyState>
    );
  const [fees, reviews, alerts] = await Promise.all([
    loadMonthlyFees(rows.map((r) => r.id)),
    loadLastReviews(rows.map((r) => r.brand.id)),
    loadBillingAlerts(
      "contract",
      rows.map((r) => r.id),
    ),
  ]);
  return (
    <>
      {rows.length >= BILLING_LIMIT ? <CutNote limit={BILLING_LIMIT} /> : null}
      <RenewalTable
        rows={rows}
        fees={fees}
        reviews={reviews}
        alerts={alerts}
        today={today}
        caption="Active contracts by renewal date"
      />
    </>
  );
}
