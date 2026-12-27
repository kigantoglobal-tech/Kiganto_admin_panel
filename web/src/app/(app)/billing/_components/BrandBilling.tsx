import { Receipt } from "lucide-react";
import Link from "next/link";
import { EmptyState } from "@/components/data/EmptyState";
import { ErrorState } from "@/components/data/ErrorState";
import { buttonVariants } from "@/components/ui/button";
import { istToday } from "@/app/(app)/decisions/_lib/registers";
import { requireMe } from "@/lib/auth/require-me";
import type { EnumValue } from "@/lib/enums";
import {
  billingAccess,
  contractWriter,
  showsBrandBilling,
} from "../_lib/access";
import { loadLooseContracts } from "../_lib/contracts";
import { loadContractLife } from "../_lib/life-data";
import {
  BILLING_LIMIT,
  loadBillingAlerts,
  loadContracts,
  loadInvoices,
  loadLastReviews,
  loadMonthlyFees,
  loadSeesBilling,
} from "../_lib/data";
import { balance, isOverdue, isUnpaid, totalOf } from "../_lib/model";
import { ContractLife } from "./ContractLife";
import { InvoiceTable } from "./InvoiceTable";
import { LooseContracts } from "./LooseContracts";
import { CutNote, TotalLine } from "./parts";
import { RenewalTable } from "./RenewalTable";

export { showsBrandBilling };

/**
 * The billing tab of a brand page (docs/02 F20, docs/09 §4): what is unpaid,
 * every invoice, and the contracts with their renewal dates. Self-contained:
 * it reads what it needs as the signed-in person, so RLS decides. It renders
 * nothing for an internal brand, or for someone who may not read this
 * brand's invoices; the page leaves the tab out in the same cases.
 */
export async function BrandBilling({
  brand,
}: {
  brand: {
    id: string;
    slug: string;
    name: string;
    kind: "client" | "internal";
    status: EnumValue<"brand_status">;
  };
}) {
  const me = await requireMe();
  if (!showsBrandBilling(me.role, brand.kind)) return null;
  const sees = await loadSeesBilling(brand.id);
  if (sees === false) return null;
  if (sees === null)
    return (
      <ErrorState description="The invoices could not be loaded. Try again in a moment." />
    );
  const today = istToday();
  const writer = contractWriter(me.role);
  const [invoices, contracts, loose, life] = await Promise.all([
    loadInvoices("all", brand.id),
    loadContracts(brand.id),
    writer ? loadLooseContracts(brand.id) : [],
    loadContractLife(brand.id),
  ]);
  const [invoiceAlerts, contractAlerts, fees, reviews] = await Promise.all([
    loadBillingAlerts(
      "invoice",
      (invoices ?? []).map((i) => i.id),
    ),
    loadBillingAlerts(
      "contract",
      (contracts ?? []).map((c) => c.id),
    ),
    loadMonthlyFees((contracts ?? []).map((c) => c.id)),
    loadLastReviews([brand.id]),
  ]);
  const unpaid = (invoices ?? []).filter(isUnpaid);
  const cut = (invoices ?? []).length >= BILLING_LIMIT;

  return (
    <section
      aria-labelledby="brand-billing-heading"
      className="flex flex-col gap-5"
      data-brand-billing={brand.id}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="brand-billing-heading" className="text-lg font-semibold">
          Billing
        </h2>
        {billingAccess(me.role) === "write" ? (
          <Link
            href={`/billing/new?brand=${brand.id}`}
            className={buttonVariants({ variant: "outline" })}
          >
            Add invoice
          </Link>
        ) : null}
      </div>

      {invoices === null ? (
        <ErrorState description="The invoices could not be loaded. Try again in a moment." />
      ) : invoices.length === 0 ? (
        <EmptyState title="No invoices yet" icon={Receipt} headingLevel={3}>
          Invoices for {brand.name} show here once Finance adds or imports them.
        </EmptyState>
      ) : (
        <>
          <div className="flex flex-wrap gap-x-6 gap-y-1">
            <TotalLine
              label="Unpaid"
              total={totalOf(unpaid.map(balance))}
              cut={cut}
            />
            <TotalLine
              label="Of that, overdue"
              total={totalOf(
                unpaid.filter((i) => isOverdue(i, today)).map(balance),
              )}
              cut={cut}
            />
          </div>
          {cut ? <CutNote limit={BILLING_LIMIT} /> : null}
          <InvoiceTable
            rows={invoices}
            alerts={invoiceAlerts}
            today={today}
            caption={`Invoices of ${brand.name}`}
            showBrand={false}
          />
        </>
      )}

      <h3 className="text-base font-semibold">Contracts and renewals</h3>
      {contracts === null ? (
        <ErrorState description="The contracts could not be loaded. Try again in a moment." />
      ) : contracts.length === 0 ? (
        <p className="text-muted-foreground text-sm">No contract recorded.</p>
      ) : (
        <RenewalTable
          rows={contracts}
          fees={fees}
          reviews={reviews}
          alerts={contractAlerts}
          today={today}
          caption={`Contracts of ${brand.name}`}
          showBrand={false}
        />
      )}
      {life === null ? (
        <ErrorState description="What happened to the contracts could not be loaded, so none can be ended or paused now. Try again in a moment." />
      ) : (
        <ContractLife
          slug={brand.slug}
          brandStatus={brand.status}
          contracts={life.contracts}
          events={life.events}
          canMove={writer === "sales" || writer === "all"}
          today={today}
          now={new Date()}
        />
      )}
      {loose === null ? (
        <ErrorState description="The contracts without a deal could not be loaded, so they cannot be corrected now. Try again in a moment." />
      ) : writer ? (
        <LooseContracts
          slug={brand.slug}
          rows={loose}
          writer={writer}
          today={today}
        />
      ) : null}
    </section>
  );
}
