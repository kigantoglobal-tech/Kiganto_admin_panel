import { ErrorState } from "@/components/data/ErrorState";
import { StatusChip } from "@/components/data/StatusChip";
import { AlertLink } from "@/components/alerts/AlertLink";
import { alertHref } from "@/components/home/model";
import { keyId } from "@/components/threads/model";
import { ThreadBadge } from "@/components/threads/ThreadBadge";
import { formatDate, formatDateTime } from "@/lib/format";
import { isInternal } from "../_lib/brand";
import type {
  BrandAlert,
  BrandHeaderData,
  BrandRecord,
} from "../_lib/brand-data";
import { HealthChips, InternalTag } from "./BrandParts";

/** "Contract from … , renews …", or what is missing (G-10). Null when this person is not shown contracts. */
export function contractText(
  contracts: BrandHeaderData["contracts"],
): string | null {
  if (contracts === "hidden") return null;
  if (contracts === null) return "Contract could not be loaded";
  const [contract] = contracts;
  if (!contract) return "No contract recorded";
  const renewal = contract.renewal_on ?? contract.end_on;
  return `Contract from ${formatDate(contract.start_on)}, ${
    renewal ? `renews ${formatDate(renewal)}` : "no renewal date"
  }${contracts.length > 1 ? ` (and ${contracts.length - 1} more)` : ""}`;
}

/**
 * The brand's header (docs/02 F7): health, Account Manager, services,
 * contract and renewal date, and the remark badge. It is the anchor a deep
 * link (?thread=) scrolls to and outlines (N2), on every tab.
 */
export function BrandHeader({
  brand,
  data,
}: {
  brand: BrandRecord;
  data: BrandHeaderData;
}) {
  const internal = isInternal(brand.kind);
  const contract = internal ? null : contractText(data.contracts);
  return (
    <header
      className="bg-card flex flex-wrap items-center gap-3 rounded-xl border p-4"
      data-remark-anchor={keyId({
        recordType: "brand",
        recordId: brand.id,
        pageKey: null,
        anchor: null,
      })}
    >
      <div className="flex min-w-0 flex-1 basis-64 flex-col gap-1">
        <h1 className="text-2xl font-semibold">{brand.name}</h1>
        <p className="text-muted-foreground text-sm">
          {[
            brand.industry,
            brand.city,
            brand.manager
              ? `Account Manager ${brand.manager}`
              : "No Account Manager",
          ]
            .filter(Boolean)
            .join(" · ")}
        </p>
        <p className="text-muted-foreground text-sm">
          {data.services === null
            ? "Services could not be loaded"
            : data.services.length > 0
              ? data.services.join(", ")
              : "No services recorded"}
        </p>
        {contract ? (
          <p className="text-muted-foreground text-sm" data-brand-contract="">
            {contract}
          </p>
        ) : null}
      </div>
      <InternalTag kind={brand.kind} />
      <HealthChips health={brand.health} updatedAt={brand.health_updated_at} />
      <StatusChip enumName="brand_status" value={brand.status} />
      <ThreadBadge
        recordType="brand"
        recordId={brand.id}
        label={brand.name}
        startPageKey="brands"
        goTo={`/brands/${brand.slug}`}
        className="opacity-100"
      />
    </header>
  );
}

/** The alert strip: only this brand's open alerts (docs/03 §5). The engine raised them (G-16). */
export function BrandAlerts({
  slug,
  view,
  alerts,
}: {
  slug: string;
  /** The query of the tab on screen (and its dates), so an alert opens over it. */
  view: Record<string, string | undefined>;
  alerts: BrandAlert[] | null;
}) {
  if (alerts === null)
    return (
      <ErrorState description="The alerts on this brand could not be loaded. Try again in a moment." />
    );
  if (alerts.length === 0) return null;
  const kept = Object.entries(view).filter((entry): entry is [string, string] =>
    Boolean(entry[1]),
  );
  return (
    <section aria-label="Alerts on this brand">
      <ul className="bg-card divide-y rounded-xl border">
        {alerts.map((alert) => {
          const href = alertHref(
            `/brands/${encodeURIComponent(slug)}`,
            new URLSearchParams([...kept, ["alert", alert.id]]).toString(),
          );
          return (
            <li
              key={alert.id}
              data-alert={alert.id}
              data-remark-anchor={keyId({
                recordType: "alert",
                recordId: alert.id,
                pageKey: null,
                anchor: null,
              })}
              className="group/badge flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2 text-sm"
            >
              <StatusChip enumName="severity" value={alert.severity} />
              <AlertLink
                alertId={alert.id}
                href={href}
                className="min-w-0 flex-1 basis-56 underline-offset-4 hover:underline"
              >
                <span className="font-medium">{alert.title}</span>
                <span className="text-muted-foreground block text-xs">
                  {alert.detail}
                </span>
              </AlertLink>
              {alert.state !== "open" ? (
                <StatusChip enumName="alert_state" value={alert.state} />
              ) : null}
              <span className="text-muted-foreground text-xs">
                Raised {formatDateTime(alert.first_seen_at)}
              </span>
              <ThreadBadge
                recordType="alert"
                recordId={alert.id}
                label={`Alert: ${alert.title}`}
                startPageKey="brands"
                goTo={href}
                place="Alerts"
              />
            </li>
          );
        })}
      </ul>
    </section>
  );
}
