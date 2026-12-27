import { Receipt } from "lucide-react";
import Link from "next/link";
import { AlertBadge } from "@/app/(app)/tasks/_shared/AlertBadge";
import { EmptyState } from "@/components/data/EmptyState";
import { ErrorState } from "@/components/data/ErrorState";
import { ScrollRegion } from "@/components/data/ScrollRegion";
import { enumLabel } from "@/lib/enums";
import { formatDate } from "@/lib/format";
import {
  BILLING_LIMIT,
  loadBillingAlerts,
  loadContracts,
  loadDueInvoices,
  loadInvoices,
} from "../_lib/data";
import { monthText, shiftMonth } from "../_lib/model";
import { InvoiceTable, TD, TH } from "./InvoiceTable";
import { CutNote } from "./parts";

/** "To send": contracts with no sent invoice for the month, then every invoice filed but not sent. */
export async function ToSend({
  month,
  today,
  canWrite,
}: {
  month: string;
  today: string;
  canWrite: boolean;
}) {
  const [due, contracts, unsent] = await Promise.all([
    loadDueInvoices(month),
    loadContracts(),
    loadInvoices("unsent"),
  ]);
  // A past month can list a contract that has ended since (its alert is still open).
  const known = new Set((contracts ?? []).map((c) => c.id));
  const ended = (due ?? [])
    .map((d) => d.contract_id)
    .filter((id) => !known.has(id));
  const others = ended.length > 0 ? await loadContracts(undefined, ended) : [];
  const [contractAlerts, invoiceAlerts] = await Promise.all([
    loadBillingAlerts(
      "contract",
      (due ?? []).map((d) => d.contract_id),
    ),
    loadBillingAlerts(
      "invoice",
      (unsent ?? []).map((i) => i.id),
    ),
  ]);
  const byId = new Map(
    [...(contracts ?? []), ...(others ?? [])].map((c) => [c.id, c]),
  );

  return (
    <div className="flex flex-col gap-6">
      <section
        aria-labelledby="to-send-heading"
        className="flex flex-col gap-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="to-send-heading" className="text-lg font-semibold">
            Monthly invoices to send, {monthText(month)}
          </h2>
          <nav aria-label="Month" className="flex gap-3 text-sm">
            {[-1, 1].map((by) => (
              <Link
                key={by}
                href={`/billing?month=${shiftMonth(month, by)}`}
                className="text-link underline-offset-4 hover:underline"
              >
                {monthText(shiftMonth(month, by))}
              </Link>
            ))}
          </nav>
        </div>
        {due === null || contracts === null ? (
          <ErrorState description="The invoices to send could not be loaded. Try again in a moment." />
        ) : due.length === 0 ? (
          <EmptyState
            title="No monthly invoice is waiting"
            icon={Receipt}
            headingLevel={3}
          >
            Every active monthly contract has a sent invoice for{" "}
            {monthText(month)}, or there is no such contract yet.
          </EmptyState>
        ) : (
          <ScrollRegion
            label="Monthly invoices to send"
            className="rounded-xl border"
          >
            <table
              className="w-full text-[13px]"
              aria-label="Monthly invoices to send"
            >
              <thead className="bg-muted/40 text-muted-foreground text-left">
                <tr>
                  <th scope="col" className={TH}>
                    Brand
                  </th>
                  <th scope="col" className={TH}>
                    Contract
                  </th>
                  <th scope="col" className={TH}>
                    Send by
                  </th>
                  <th scope="col" className={TH}>
                    Invoice
                  </th>
                  <th scope="col" className={TH}>
                    <span className="sr-only">Alerts</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {due.map((row) => {
                  const contract = byId.get(row.contract_id);
                  const brand = contract?.brand.name ?? "Brand not loaded";
                  const late = row.due_by !== null && row.due_by < today;
                  return (
                    <tr
                      key={row.contract_id}
                      data-due-contract={row.contract_id}
                      className="h-9 border-t align-top"
                    >
                      <td className={`${TD} font-medium`}>{brand}</td>
                      <td className={TD}>
                        {contract
                          ? `${contract.number ?? "No number"} · ${enumLabel("pricing_model", contract.pricing_model)}`
                          : "Not loaded"}
                      </td>
                      <td className={`${TD} whitespace-nowrap`}>
                        <span
                          className={
                            late
                              ? "text-status-critical font-medium"
                              : undefined
                          }
                        >
                          {formatDate(row.due_by, {
                            missing: contract?.imported_on?.startsWith(month)
                              ? "Loaded this month, not asked for"
                              : "Started after the due day",
                          })}
                          {late ? " · late" : ""}
                        </span>
                      </td>
                      <td className={TD}>
                        {row.invoice_id ? (
                          <Link
                            href={`/billing/${row.invoice_id}`}
                            className="text-link font-medium underline-offset-4 hover:underline"
                          >
                            Open the invoice of {brand}
                          </Link>
                        ) : canWrite ? (
                          <Link
                            href={`/billing/new?contract=${row.contract_id}&month=${month}`}
                            className="text-link font-medium underline-offset-4 hover:underline"
                          >
                            Add the invoice of {brand}
                          </Link>
                        ) : (
                          "Not added by Finance yet"
                        )}
                      </td>
                      <td className={TD}>
                        <AlertBadge
                          label={`Contract of ${brand}`}
                          count={contractAlerts.get(row.contract_id)}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </ScrollRegion>
        )}
      </section>
      <section aria-labelledby="unsent-heading" className="flex flex-col gap-3">
        <h2 id="unsent-heading" className="text-lg font-semibold">
          Invoices added but not sent
        </h2>
        {unsent === null ? (
          <ErrorState description="The invoices could not be loaded. Try again in a moment." />
        ) : unsent.length === 0 ? (
          <p className="text-muted-foreground text-sm">None.</p>
        ) : (
          <>
            {unsent.length >= BILLING_LIMIT ? (
              <CutNote limit={BILLING_LIMIT} />
            ) : null}
            <InvoiceTable
              rows={unsent}
              alerts={invoiceAlerts}
              today={today}
              caption="Invoices added but not sent"
            />
          </>
        )}
      </section>
    </div>
  );
}
