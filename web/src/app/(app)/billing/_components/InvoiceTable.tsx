import Link from "next/link";
import { AlertBadge } from "@/app/(app)/tasks/_shared/AlertBadge";
import type { AlertBadgeCount } from "@/app/(app)/tasks/_shared/alert-badges";
import { ScrollRegion } from "@/components/data/ScrollRegion";
import { StatusChip } from "@/components/data/StatusChip";
import { keyId } from "@/components/threads/model";
import { BEHIND_TEXT } from "@/components/threads/behind-text";
import { ThreadBadge } from "@/components/threads/ThreadBadge";
import { enumLabel } from "@/lib/enums";
import { formatDate, formatRupees } from "@/lib/format";
import { cn } from "@/lib/utils";
import {
  amountDue,
  balance,
  invoiceName,
  type InvoiceRow,
  isOverdue,
  monthText,
  livePayments,
  received,
  tdsWithheld,
} from "../_lib/model";

export const TH = "px-3 py-2 font-medium";
export const TD = "px-3 py-1.5";
const NUM = "text-right tabular-nums whitespace-nowrap";

export function InvoiceBadges({
  row,
  alert,
  follows = false,
}: {
  row: InvoiceRow;
  alert?: AlertBadgeCount;
  /** Right behind the number, not in a column of their own. */
  follows?: boolean;
}) {
  const label = `${invoiceName(row)}, ${row.brand.name}`;
  return (
    <span
      className={cn(
        "group/badge inline-flex items-center gap-1",
        follows && BEHIND_TEXT,
      )}
    >
      <ThreadBadge
        recordType="invoice"
        recordId={row.id}
        label={label}
        startPageKey="billing"
        goTo={`/billing/${row.id}`}
        place="Billing"
        follows={follows}
      />
      <AlertBadge label={label} count={alert} />
    </span>
  );
}

export function DueDate({ row, today }: { row: InvoiceRow; today: string }) {
  const overdue = isOverdue(row, today);
  return (
    <span className={overdue ? "text-status-critical font-medium" : undefined}>
      {formatDate(row.due_on, { missing: "No due date" })}
      {overdue ? " · overdue" : ""}
    </span>
  );
}

/** What is still to be paid; a credit note or a void invoice owes nothing, a missing total says so (G-10). */
export function BalanceText({ row }: { row: InvoiceRow }) {
  if (row.kind === "credit_note" || row.status === "void")
    return <>Not applicable</>;
  const left = balance(row);
  if (left !== null && left < 0)
    return <>{formatRupees(-left, { paise: "always" })} overpaid</>;
  return (
    <>{formatRupees(left, { paise: "always", missing: "data incomplete" })}</>
  );
}

/** Invoices with what is due, received and left, each row with its remark and alert badges. */
export function InvoiceTable({
  rows,
  alerts,
  today,
  caption,
  showBrand = true,
}: {
  rows: InvoiceRow[];
  alerts: Map<string, AlertBadgeCount>;
  today: string;
  caption: string;
  showBrand?: boolean;
}) {
  return (
    <ScrollRegion label={caption} className="rounded-xl border">
      <table className="w-full text-[13px]" aria-label={caption}>
        <thead className="bg-muted/40 text-muted-foreground text-left">
          <tr>
            <th scope="col" className={TH}>
              Invoice
            </th>
            {showBrand ? (
              <th scope="col" className={TH}>
                Brand
              </th>
            ) : null}
            <th scope="col" className={TH}>
              Month
            </th>
            <th scope="col" className={TH}>
              Status
            </th>
            <th scope="col" className={TH}>
              Sent
            </th>
            <th scope="col" className={TH}>
              Due
            </th>
            <th scope="col" className={`${TH} text-right`}>
              Total with GST
            </th>
            <th scope="col" className={`${TH} text-right`}>
              Received
            </th>
            <th scope="col" className={`${TH} text-right`}>
              Balance
            </th>
            <th scope="col" className={TH}>
              <span className="sr-only">Remarks and alerts</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr
              key={row.id}
              data-invoice-id={row.id}
              data-remark-anchor={keyId({
                recordType: "invoice",
                recordId: row.id,
                pageKey: null,
                anchor: null,
              })}
              className="h-9 border-t align-top"
            >
              <td className={TD}>
                <Link
                  href={`/billing/${row.id}`}
                  className="text-link font-medium underline-offset-4 hover:underline"
                >
                  {invoiceName(row)}
                </Link>
                {row.number && row.kind !== "tax_invoice" ? (
                  <span className="text-muted-foreground">
                    {" "}
                    · {enumLabel("invoice_kind", row.kind)}
                  </span>
                ) : null}
              </td>
              {showBrand ? (
                <td className={TD}>
                  <Link
                    href={`/brands/${row.brand.slug}`}
                    className="underline-offset-4 hover:underline"
                  >
                    {row.brand.name}
                  </Link>
                </td>
              ) : null}
              <td className={`${TD} whitespace-nowrap`}>
                {monthText(row.period_month)}
              </td>
              <td className={TD}>
                <StatusChip enumName="invoice_status" value={row.status} />
              </td>
              <td className={`${TD} whitespace-nowrap`}>
                {formatDate(row.sent_on, { missing: "Not recorded" })}
              </td>
              <td className={`${TD} whitespace-nowrap`}>
                <DueDate row={row} today={today} />
              </td>
              <td className={`${TD} ${NUM}`}>
                {formatRupees(amountDue(row), {
                  paise: "always",
                  missing: "data incomplete",
                })}
              </td>
              <td className={`${TD} ${NUM}`}>
                {livePayments(row.payments).length === 0
                  ? "None recorded"
                  : formatRupees(received(row), { paise: "always" })}
                {tdsWithheld(row) > 0 ? (
                  <span className="text-muted-foreground block">
                    TDS withheld{" "}
                    {formatRupees(tdsWithheld(row), { paise: "always" })}
                  </span>
                ) : null}
              </td>
              <td className={`${TD} ${NUM}`}>
                <BalanceText row={row} />
              </td>
              <td className={TD}>
                <InvoiceBadges row={row} alert={alerts.get(row.id)} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </ScrollRegion>
  );
}
