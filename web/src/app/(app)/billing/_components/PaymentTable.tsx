import Link from "next/link";
import { ScrollRegion } from "@/components/data/ScrollRegion";
import { enumLabel } from "@/lib/enums";
import { formatDate, formatRupees } from "@/lib/format";
import type { ReceivedPayment } from "../_lib/data";
import { invoiceName, type PaymentRow } from "../_lib/model";
import { TD, TH } from "./InvoiceTable";

/** Payments received: of one invoice, or (with `invoice` on each row) across invoices. */
export function PaymentTable({
  rows,
  caption,
}: {
  rows: (PaymentRow & { invoice?: ReceivedPayment["invoice"] })[];
  caption: string;
}) {
  const across = rows.some((row) => row.invoice);
  return (
    <ScrollRegion label={caption} className="rounded-xl border">
      <table className="w-full text-[13px]" aria-label={caption}>
        <thead className="bg-muted/40 text-muted-foreground text-left">
          <tr>
            <th scope="col" className={TH}>
              Received
            </th>
            {across ? (
              <>
                <th scope="col" className={TH}>
                  Brand
                </th>
                <th scope="col" className={TH}>
                  Invoice
                </th>
              </>
            ) : null}
            <th scope="col" className={`${TH} text-right`}>
              Amount
            </th>
            <th scope="col" className={`${TH} text-right`}>
              TDS withheld
            </th>
            <th scope="col" className={TH}>
              Method
            </th>
            <th scope="col" className={TH}>
              Reference
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr
              key={row.id}
              data-payment-id={row.id}
              className="h-9 border-t align-top"
            >
              <td className={`${TD} whitespace-nowrap`}>
                {formatDate(row.received_on)}
              </td>
              {across ? (
                <>
                  <td className={TD}>{row.invoice?.brand.name}</td>
                  <td className={TD}>
                    {row.invoice ? (
                      <Link
                        href={`/billing/${row.invoice.id}`}
                        className="text-link font-medium underline-offset-4 hover:underline"
                      >
                        {invoiceName(row.invoice)}
                      </Link>
                    ) : null}
                  </td>
                </>
              ) : null}
              <td className={`${TD} text-right whitespace-nowrap tabular-nums`}>
                <span className={row.cancelled_at ? "line-through" : undefined}>
                  {formatRupees(row.amount, { paise: "always" })}
                </span>
                {row.cancelled_at ? (
                  <span className="text-muted-foreground block whitespace-normal">
                    Cancelled {formatDate(row.cancelled_at)}
                    {row.cancelled_by ? ` by ${row.cancelled_by}` : ""}:{" "}
                    {row.cancel_reason}
                  </span>
                ) : null}
              </td>
              <td className={`${TD} text-right whitespace-nowrap tabular-nums`}>
                {row.tds === null || row.tds === 0
                  ? "None"
                  : formatRupees(row.tds, { paise: "always" })}
              </td>
              <td className={TD}>
                {row.method
                  ? enumLabel("payment_method", row.method)
                  : "Not recorded"}
              </td>
              <td className={TD}>{row.reference ?? "Not recorded"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </ScrollRegion>
  );
}
