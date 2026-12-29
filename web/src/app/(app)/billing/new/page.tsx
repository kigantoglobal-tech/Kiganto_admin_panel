import { CancelLink } from "@/components/layout/BackLink";
import type { Metadata } from "next";
import {
  istToday,
  one,
  type SearchParams,
} from "@/app/(app)/decisions/_lib/registers";
import { ErrorState } from "@/components/data/ErrorState";
import { requireMe } from "@/lib/auth/require-me";
import { isUuid } from "@/lib/deeplink";
import { enumLabel } from "@/lib/enums";
import { toRupeesString } from "@/lib/format";
import { CreateInvoiceForm } from "../_components/InvoiceForms";
import { BillingNoAccess } from "../_components/parts";
import { billingAccess } from "../_lib/access";
import {
  loadClientBrands,
  loadContracts,
  loadDueInvoices,
  loadMonthlyFees,
} from "../_lib/data";
import { gstOf, pickMonth, shiftMonth } from "../_lib/model";

export const metadata: Metadata = { title: "Add invoice · Kiganto OS" };

/**
 * /billing/new: Finance, the Business Head or the Founder adds an invoice by hand (TODO(Q-08), default B).
 * ?contract= and ?month= from "To send" offer the contract's monthly fee and
 * GST rate as a start; Finance checks and saves them. A contract that has
 * ended is offered too when the address names it, or when the invoice of its
 * last month is still to be sent.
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
  const today = istToday();
  const month = pickMonth(one(params.month), today);
  const now = today.slice(0, 7);
  const [active, brands, ...due] = await Promise.all([
    loadContracts(),
    loadClientBrands(),
    // An unsent invoice of last month is still listed while its alert is open.
    ...[...new Set([month, now, shiftMonth(now, -1)])].map(loadDueInvoices),
  ]);
  const known = new Set((active ?? []).map((c) => c.id));
  const named = one(params.contract);
  const others = [
    ...new Set([
      ...(named && isUuid(named) ? [named] : []),
      ...due.flatMap((rows) => (rows ?? []).map((row) => row.contract_id)),
    ]),
  ].filter((id) => !known.has(id));
  const ended = others.length > 0 ? await loadContracts(undefined, others) : [];
  const contracts =
    active === null || ended === null || due.includes(null)
      ? null
      : [
          ...active,
          ...ended.filter(
            (c) => c.status !== "draft" && c.status !== "cancelled",
          ),
        ];
  const contract = contracts?.find((c) => c.id === one(params.contract));
  const brand = brands?.find((b) => b.id === one(params.brand));
  const fee = contract
    ? ((await loadMonthlyFees([contract.id]))?.get(contract.id) ?? null)
    : null;

  return (
    <div className="flex flex-col gap-5">
      <div>
        <CancelLink
          href="/billing"
          className="text-link text-sm underline-offset-4 hover:underline"
        >
          Cancel
        </CancelLink>
        <h1 className="mt-1 text-2xl font-semibold">Add invoice</h1>
      </div>
      {contracts === null || brands === null ? (
        <ErrorState description="The form could not be loaded. Try again in a moment." />
      ) : (
        <CreateInvoiceForm
          contracts={contracts.map((c) => ({
            id: c.id,
            label: `${c.brand.name} · ${c.number ?? "No number"} · ${enumLabel("pricing_model", c.pricing_model)}${c.status === "active" ? "" : ` · ${enumLabel("contract_status", c.status)}`}`,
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
            period_month: contract ? month : "",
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
