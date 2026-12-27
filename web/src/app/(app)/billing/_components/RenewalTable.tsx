import Link from "next/link";
import { AlertBadge } from "@/app/(app)/tasks/_shared/AlertBadge";
import type { AlertBadgeCount } from "@/app/(app)/tasks/_shared/alert-badges";
import { ScrollRegion } from "@/components/data/ScrollRegion";
import { StatusChip } from "@/components/data/StatusChip";
import { enumLabel } from "@/lib/enums";
import { formatDate, formatRupees } from "@/lib/format";
import type { BillingContract } from "../_lib/data";
import { TD, TH } from "./InvoiceTable";

/** Contracts with their renewal date and the brand's last account review. */
export function RenewalTable({
  rows,
  fees,
  reviews,
  alerts,
  today,
  caption,
  showBrand = true,
}: {
  rows: BillingContract[];
  /** Null when the fees could not be read. */
  fees: Map<string, number | null> | null;
  /** Null when the reviews could not be read. */
  reviews: Map<string, string> | null;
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
            {showBrand ? (
              <th scope="col" className={TH}>
                Brand
              </th>
            ) : null}
            <th scope="col" className={TH}>
              Contract
            </th>
            <th scope="col" className={TH}>
              Status
            </th>
            <th scope="col" className={`${TH} text-right`}>
              Monthly fee
            </th>
            <th scope="col" className={TH}>
              Renews or ends
            </th>
            <th scope="col" className={TH}>
              Last account review
            </th>
            <th scope="col" className={TH}>
              <span className="sr-only">Alerts</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const word =
              row.status === "ended"
                ? "Ended "
                : row.end_decided_at
                  ? "Ends "
                  : "";
            const passed =
              row.status === "active" &&
              !row.end_decided_at &&
              row.renewal_on !== null &&
              row.renewal_on < today;
            return (
              <tr
                key={row.id}
                data-contract-id={row.id}
                className="h-9 border-t align-top"
              >
                {showBrand ? (
                  <td className={TD}>
                    <Link
                      href={`/brands/${row.brand.slug}`}
                      className="text-link font-medium underline-offset-4 hover:underline"
                    >
                      {row.brand.name}
                    </Link>
                  </td>
                ) : null}
                <td className={TD}>
                  {row.number ?? "No number"} ·{" "}
                  {enumLabel("pricing_model", row.pricing_model)}
                </td>
                <td className={TD}>
                  <StatusChip enumName="contract_status" value={row.status} />
                </td>
                <td className={`${TD} text-right tabular-nums`}>
                  {fees === null
                    ? "Could not be loaded"
                    : formatRupees(fees.get(row.id), {
                        missing: "Not recorded",
                      })}
                </td>
                <td className={`${TD} whitespace-nowrap`}>
                  <span
                    className={
                      passed ? "text-status-critical font-medium" : undefined
                    }
                  >
                    {word}
                    {formatDate(row.renewal_on, {
                      year: "always",
                      missing:
                        row.status === "ended"
                          ? "on a day not recorded"
                          : "Rolling, no end date",
                    })}
                    {passed ? " · date passed" : ""}
                  </span>
                </td>
                <td className={`${TD} whitespace-nowrap`}>
                  {reviews === null ? (
                    "Could not be loaded"
                  ) : (
                    <ReviewLink
                      brand={row.brand}
                      text={formatDate(reviews.get(row.brand.id), {
                        missing: "None recorded",
                      })}
                    />
                  )}
                </td>
                <td className={TD}>
                  <AlertBadge
                    label={`Contract of ${row.brand.name}`}
                    count={alerts.get(row.id)}
                  />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </ScrollRegion>
  );
}

/** The alert "Renewal due" opens this list, so the way to record the review is here. */
function ReviewLink({
  brand,
  text,
}: {
  brand: { slug: string; name: string };
  text: string;
}) {
  return (
    <Link
      href={`/brands/${encodeURIComponent(brand.slug)}?tab=overview#brand-reviews`}
      aria-label={`${text}, account reviews of ${brand.name}`}
      className="text-link underline underline-offset-4"
    >
      {text}
    </Link>
  );
}
