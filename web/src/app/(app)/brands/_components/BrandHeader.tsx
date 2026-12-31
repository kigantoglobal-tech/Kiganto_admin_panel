import { ErrorState } from "@/components/data/ErrorState";
import { PageHead } from "@/components/data/Page";
import { StatusChip } from "@/components/data/StatusChip";
import { AlertStrip } from "@/components/alerts/AlertStrip";
import { alertHref } from "@/components/home/model";
import { keyId } from "@/components/threads/model";
import { ThreadBadge } from "@/components/threads/ThreadBadge";
import { isInternal } from "../_lib/brand";
import type { BrandAlert, BrandRecord } from "../_lib/brand-data";
import { monthName } from "../[slug]/_components/DeliverablesModel";
import { HealthChips, InternalTag } from "./BrandParts";

/**
 * The top of a brand (docs/02 F7, prototype P:1311): its name, then in one
 * line what it does, since when, who looks after it and how it stands; the
 * status and the remark badge to the right. It is the anchor a deep link
 * (?thread=) scrolls to and outlines (N2), on every tab.
 */
export function BrandHeader({ brand }: { brand: BrandRecord }) {
  const facts = [
    brand.industry,
    brand.city,
    brand.client_since
      ? `${isInternal(brand.kind) ? "since" : "client since"} ${monthName(`${brand.client_since.slice(0, 7)}-01`)}`
      : null,
    brand.manager ? `Account Manager ${brand.manager}` : "No Account Manager",
  ].filter(Boolean);
  return (
    <header
      className="mb-2.5 flex min-w-0 flex-col rounded-xl"
      data-remark-anchor={keyId({
        recordType: "brand",
        recordId: brand.id,
        pageKey: null,
        anchor: null,
      })}
    >
      <PageHead
        title={brand.name}
        lede={
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            {facts.join(" · ")}
            <HealthChips
              health={brand.health}
              updatedAt={brand.health_updated_at}
            />
          </span>
        }
        actions={
          <>
            <InternalTag kind={brand.kind} />
            <StatusChip enumName="brand_status" value={brand.status} />
            <ThreadBadge
              recordType="brand"
              recordId={brand.id}
              label={brand.name}
              startPageKey="brands"
              goTo={`/brands/${brand.slug}`}
              className="opacity-100"
            />
          </>
        }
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
  const kept = Object.entries(view).filter((entry): entry is [string, string] =>
    Boolean(entry[1]),
  );
  return (
    <AlertStrip
      label="Alerts on this brand"
      alerts={alerts}
      hrefOf={(id) =>
        alertHref(
          `/brands/${encodeURIComponent(slug)}`,
          new URLSearchParams([...kept, ["alert", id]]).toString(),
        )
      }
      pageKey="brands"
    />
  );
}
