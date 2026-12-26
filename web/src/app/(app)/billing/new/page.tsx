import type { Metadata } from "next";
import Link from "next/link";
import {
  istToday,
  one,
  type SearchParams,
} from "@/app/(app)/decisions/_lib/registers";
import { ErrorState } from "@/components/data/ErrorState";
import { requireMe } from "@/lib/auth/require-me";
import { enumLabel } from "@/lib/enums";
import { toRupeesString } from "@/lib/format";
import { CreateInvoiceForm } from "../_components/InvoiceForms";
import { BillingNoAccess } from "../_components/parts";
import { billingAccess } from "../_lib/access";
import { loadClientBrands, loadContracts, loadMonthlyFees } from "../_lib/data";
import { gstOf, pickMonth } from "../_lib/model";

export const metadata: Metadata = { title: "Add invoice · Kiganto OS" };

/**
 * /billing/new: Finance, the Business Head or the Founder adds an invoice by hand (TODO(Q-08), default B).
 * ?contract= and ?month= from "To send" offer the contract's monthly fee and
 * GST rate as a start; Finance checks and saves them.
 */
export default async function NewInvoicePage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const me = await requireMe();
  if (billingAccess(me.role) !== "write")
    return (
      <div className="flex flex-col gap-6">
        <h1 className="text-2xl font-semibold">Add invoice</h1>
        <BillingNoAccess />
      </div>
    );
  const params = await searchParams;
  const [contracts, brands] = await Promise.all([
    loadContracts(),
    loadClientBrands(),
  ]);
  const contract = contracts?.find((c) => c.id === one(params.contract));
  const brand = brands?.find((b) => b.id === one(params.brand));
  const fee = contract
    ? ((await loadMonthlyFees([contract.id]))?.get(contract.id) ?? null)
    : null;
  const today = istToday();

  return (
    <div className="flex flex-col gap-5">
      <div>
        <Link
          href="/billing"
          className="text-link text-sm underline-offset-4 hover:underline"
        >
          Back to billing
        </Link>
        <h1 className="mt-1 text-2xl font-semibold">Add invoice</h1>
      </div>
      {contracts === null || brands === null ? (
        <ErrorState description="The form could not be loaded. Try again in a moment." />
      ) : (
        <CreateInvoiceForm
          contracts={contracts.map((c) => ({
            id: c.id,
            label: `${c.brand.name} · ${c.number ?? "No number"} · ${enumLabel("pricing_model", c.pricing_model)}`,
          }))}
          brands={brands.map((b) => ({ id: b.id, label: b.name }))}
          billTo={
            contract
              ? `contract:${contract.id}`
              : brand
                ? `brand:${brand.id}`
                : ""
          }
          start={{
            number: "",
            period_month: contract ? pickMonth(one(params.month), today) : "",
            issued_on: today,
            due_on: "",
            amount: fee === null ? "" : toRupeesString(fee),
            gst:
              fee === null || contract?.gst_rate == null
                ? ""
                : toRupeesString(gstOf(fee, Number(contract.gst_rate))),
            pdf_url: "",
          }}
        />
      )}
    </div>
  );
}
