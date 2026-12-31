import { BackLink } from "@/components/layout/BackLink";
import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { istToday, UUID } from "@/app/(app)/decisions/_lib/registers";
import { ErrorState } from "@/components/data/ErrorState";
import { NoAccess } from "@/components/data/NoAccess";
import { Page, PageHead } from "@/components/data/Page";
import { Section } from "@/components/data/Section";
import { StatusChip } from "@/components/data/StatusChip";
import { keyId } from "@/components/threads/model";
import { requireMe } from "@/lib/auth/require-me";
import { enumLabel } from "@/lib/enums";
import { formatDate, formatRupees, toRupeesString } from "@/lib/format";
import {
  CancelPaymentForm,
  EditInvoiceForm,
  EditPaymentForm,
  MarkNotSentForm,
  MarkSentForm,
  PaymentForm,
  VoidInvoiceForm,
} from "../_components/InvoiceForms";
import {
  BalanceText,
  DueDate,
  InvoiceBadges,
} from "../_components/InvoiceTable";
import { BillingNoAccess } from "../_components/parts";
import { PaymentTable } from "../_components/PaymentTable";
import { billingAccess, canMarkSent, canUndoSent } from "../_lib/access";
import { loadBillingAlerts, loadInvoice } from "../_lib/data";
import {
  amountDue,
  balance,
  invoiceName,
  isUnsent,
  livePayments,
  monthText,
  received,
  tdsWithheld,
} from "../_lib/model";

export const metadata: Metadata = { title: "Invoice · Kiganto OS" };

/**
 * /billing/[id]: one invoice, its payments and what the person may do with
 * it. An invoice RLS does not return shows the same panel as one that does
 * not exist.
 */
export default async function InvoicePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const me = await requireMe();
  const access = billingAccess(me.role);
  if (access === "none") return <BillingNoAccess />;
  const { id } = await params;
  const row = UUID.test(id) ? await loadInvoice(id) : null;
  if (row === "error")
    return (
      <ErrorState description="The invoice could not be loaded. Try again in a moment." />
    );
  if (row === null)
    return (
      <NoAccess
        actions={
          <BackLink
            href="/billing"
            className="text-link text-sm font-medium underline underline-offset-4"
          >
            Back to billing
          </BackLink>
        }
      >
        This invoice does not exist, or it belongs to a brand you do not manage.
      </NoAccess>
    );
  const today = istToday();
  const alerts = await loadBillingAlerts("invoice", [row.id]);
  const money = (value: number | null, missing: string) =>
    formatRupees(value, { paise: "always", missing });
  const left = balance(row);
  const live = livePayments(row.payments);
  const facts: [string, ReactNode][] = [
    ["Kind", enumLabel("invoice_kind", row.kind)],
    ["Month billed", monthText(row.period_month)],
    [
      "Contract",
      row.contract ? (row.contract.number ?? "No number") : "No contract",
    ],
    ["Issued", formatDate(row.issued_on, { missing: "Not recorded" })],
    ["Due", <DueDate key="due" row={row} today={today} />],
    [
      "Sent",
      row.sent_on
        ? `${formatDate(row.sent_on)}${row.sent_by ? `, marked by ${row.sent_by}` : ""}`
        : isUnsent(row)
          ? "Not sent"
          : "Not recorded",
    ],
    ["Paid", formatDate(row.paid_on, { missing: "Not fully paid" })],
    ["Amount before GST", money(row.amount, "Not recorded")],
    ["GST", money(row.gst, "Not recorded")],
    ["Total with GST", money(amountDue(row), "data incomplete")],
    [
      "Received",
      live.length === 0 ? "None recorded" : money(received(row), ""),
    ],
    [
      "TDS withheld",
      tdsWithheld(row) > 0 ? money(tdsWithheld(row), "") : "None",
    ],
    ["Balance", <BalanceText key="balance" row={row} />],
    [
      "Entered through",
      row.source === "finance_invoice" ? "Finance Invoice" : "The panel",
    ],
  ];

  return (
    <Page
      data-remark-anchor={keyId({
        recordType: "invoice",
        recordId: row.id,
        pageKey: null,
        anchor: null,
      })}
    >
      <PageHead
        above={
          <BackLink
            href="/billing"
            className="text-link w-fit text-sm underline-offset-4 hover:underline"
          >
            Back to billing
          </BackLink>
        }
        title={invoiceName(row)}
        lede={
          <>
            {enumLabel("invoice_kind", row.kind)} for{" "}
            <Link
              href={`/brands/${row.brand.slug}`}
              className="text-link underline underline-offset-4"
            >
              {row.brand.name}
            </Link>
            {row.period_month ? `, ${monthText(row.period_month)}` : ""}.
          </>
        }
      >
        <div className="flex flex-wrap items-center gap-2">
          <StatusChip enumName="invoice_status" value={row.status} />
          <InvoiceBadges row={row} alert={alerts.get(row.id)} />
        </div>
      </PageHead>

      <Section id="invoice-details" title="Details">
        <dl className="grid grid-cols-1 gap-x-6 gap-y-2 text-sm sm:grid-cols-2 lg:grid-cols-3">
          {facts.map(([label, value]) => (
            <div key={label}>
              <dt className="text-muted-foreground">{label}</dt>
              <dd className="tabular-nums">{value}</dd>
            </div>
          ))}
        </dl>
        {row.pdf_url?.startsWith("https://") ? (
          <p>
            <a
              href={row.pdf_url}
              target="_blank"
              rel="noopener noreferrer"
              className="text-link text-sm font-medium underline underline-offset-4"
            >
              Open the PDF (new tab)
            </a>
          </p>
        ) : null}
      </Section>

      {canMarkSent(access) && isUnsent(row) ? (
        <Section id="invoice-mark-sent" title="Mark sent">
          <MarkSentForm id={row.id} today={today} />
        </Section>
      ) : null}
      {canMarkSent(access) && row.status === "sent" ? (
        <Section id="invoice-undo-sent" title="Marked sent by mistake?">
          {canUndoSent(access, row, today) ? (
            <MarkNotSentForm id={row.id} />
          ) : (
            <p className="text-muted-foreground text-sm">
              The due date has passed, so only Finance, the Business Head or the
              Founder can undo this.
            </p>
          )}
        </Section>
      ) : null}

      <Section id="invoice-payments" title="Payments received">
        {row.payments.length === 0 ? (
          <p className="text-muted-foreground text-sm">No payment recorded.</p>
        ) : (
          <PaymentTable
            rows={row.payments}
            caption={`Payments on ${invoiceName(row)}`}
          />
        )}
        {access === "write"
          ? live.map((p) => (
              <details
                key={p.id}
                className="text-sm"
                data-correct-payment={p.id}
              >
                <summary className="text-link cursor-pointer font-medium">
                  Correct or cancel {money(p.amount, "")} of{" "}
                  {formatDate(p.received_on)}
                </summary>
                <div className="mt-3 flex flex-col gap-6">
                  <EditPaymentForm
                    id={p.id}
                    today={today}
                    start={{
                      amount: toRupeesString(p.amount),
                      tds: p.tds === null ? "" : toRupeesString(p.tds),
                      received_on: p.received_on,
                      method: p.method ?? "",
                      reference: p.reference ?? "",
                    }}
                  />
                  <CancelPaymentForm id={p.id} />
                </div>
              </details>
            ))
          : null}
        {access === "write" &&
        row.kind !== "credit_note" &&
        row.status !== "void" &&
        row.status !== "paid" ? (
          <PaymentForm
            id={row.id}
            today={today}
            left={left !== null && left > 0 ? toRupeesString(left) : ""}
          />
        ) : null}
      </Section>

      {access === "write" && row.status !== "void" ? (
        <Section id="invoice-edit" title="Edit">
          <EditInvoiceForm
            id={row.id}
            start={{
              number: row.number ?? "",
              period_month: row.period_month?.slice(0, 7) ?? "",
              issued_on: row.issued_on ?? "",
              due_on: row.due_on ?? "",
              amount: toRupeesString(row.amount),
              gst: row.gst === null ? "" : toRupeesString(row.gst),
              pdf_url: row.pdf_url ?? "",
            }}
          />
        </Section>
      ) : null}
      {access === "write" && (isUnsent(row) || row.status === "sent") ? (
        <Section id="invoice-void" title="Void">
          <VoidInvoiceForm id={row.id} />
        </Section>
      ) : null}
    </Page>
  );
}
