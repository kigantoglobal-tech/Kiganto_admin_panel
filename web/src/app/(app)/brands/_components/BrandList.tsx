"use client";

import { Briefcase, Search } from "lucide-react";
import { useState } from "react";
import { CardGrid } from "@/components/data/Cols";
import { EmptyState } from "@/components/data/EmptyState";
import { Card } from "@/components/data/Section";
import { StatusChip } from "@/components/data/StatusChip";
import { BrandCard } from "@/components/home/BrandCard";
import type { BrandCardRow } from "@/components/home/data";
import { keyId } from "@/components/threads/model";
import { enumLabel } from "@/lib/enums";
import { formatDate } from "@/lib/format";
import { AlertBadge } from "../../tasks/_shared/AlertBadge";
import type { AlertBadgeCount } from "../../tasks/_shared/alert-badges";
import { deliveryText } from "../_lib/brand";
import type { BrandListRow } from "../_lib/brand-data";
import { InternalTag } from "./BrandParts";

export type BrandRow = Omit<BrandListRow, "services"> & {
  card: BrandCardRow;
  /** "hidden": contracts are not shown to this person, which is not the same as none (G-10). */
  services: BrandListRow["services"] | "hidden";
  alerts?: AlertBadgeCount;
};

/** What the search looks in: name, sector, Account Manager and services. */
const textOf = (brand: BrandRow) =>
  [
    brand.name,
    brand.card.category,
    brand.manager,
    ...(brand.services === "hidden" ? [] : (brand.services ?? [])),
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();

/**
 * The brands the person can read (RLS) as cards (P:1221, P:1307), with a
 * search and a remark badge on every one (N1, N14). The badge opens the
 * brand's chat over this page and never navigates; what is typed in the
 * search stays.
 */
export function BrandList({ brands }: { brands: BrandRow[] }) {
  const [search, setSearch] = useState("");
  const wanted = search.trim().toLowerCase();
  const shown = brands.filter((b) => textOf(b).includes(wanted));
  if (brands.length === 0) {
    return (
      <EmptyState title="No brands to show" icon={Briefcase}>
        Brands you work on, or that are shared with you, show here.
      </EmptyState>
    );
  }
  return (
    <div className="flex flex-col gap-3">
      <label className="relative flex max-w-sm items-center">
        <span className="sr-only">Search brands</span>
        <Search
          aria-hidden="true"
          className="text-muted-foreground absolute left-2.5 size-4"
        />
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search brands"
          className="bg-background h-9 w-full rounded-lg border pr-3 pl-8 text-sm"
        />
      </label>
      <p role="status" className="sr-only">
        {wanted
          ? shown.length === 1
            ? "1 brand"
            : `${shown.length} brands`
          : ""}
      </p>
      {shown.length > 0 ? (
        <CardGrid label="Brands" size="wide">
          {shown.map((b) => (
            <BrandEntry key={b.id} brand={b} />
          ))}
        </CardGrid>
      ) : (
        <p className="text-muted-foreground py-6 text-sm">
          No brand matches the search.
        </p>
      )}
    </div>
  );
}

/**
 * The brand card of the homes with what the list says on top of it: status,
 * internal, the last health call when it is old, open alerts, services and
 * this month's delivery. The inner card gives up its frame, so it is one card.
 */
function BrandEntry({ brand }: { brand: BrandRow }) {
  const { card, health, health_updated_at: at, services } = brand;
  return (
    <div
      data-remark-anchor={keyId({
        recordType: "brand",
        recordId: brand.id,
        pageKey: null,
        anchor: null,
      })}
      data-brand-row={brand.slug}
    >
      <Card className="h-full [&>[data-card]]:contents">
        <BrandCard brand={card} />
        <div className="mt-auto flex flex-col gap-1.5 border-t pt-3">
          <div className="flex flex-wrap items-center gap-2">
            <StatusChip enumName="brand_status" value={brand.status} />
            <InternalTag kind={brand.kind} />
            <AlertBadge label={brand.name} count={brand.alerts} />
          </div>
          {!card.health && health ? (
            <p
              className="text-muted-foreground text-[13px]"
              data-health-stale=""
            >
              Last health: {enumLabel("health", health)}
              {at ? `, ${formatDate(at)}` : ""}
            </p>
          ) : null}
          {services === "hidden" ? null : (
            <p className="text-muted-foreground text-[13px]">
              {services === null
                ? "Services could not be loaded"
                : services.length > 0
                  ? services.join(", ")
                  : "No services recorded"}
            </p>
          )}
          <Delivery brand={brand} />
        </div>
      </Card>
    </div>
  );
}

/** This month's delivery (docs/09 §4); a brand behind says so in words, the colour only helps. */
function Delivery({ brand }: { brand: BrandRow }) {
  const delivery = deliveryText(brand.delivery, brand.kind);
  return delivery ? (
    <p
      data-delivery={brand.slug}
      className={
        delivery.behind
          ? "text-status-attention text-[13px]"
          : "text-muted-foreground text-[13px]"
      }
    >
      {delivery.text}
    </p>
  ) : null;
}
