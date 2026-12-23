"use client";

import { Briefcase, Search } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { EmptyState } from "@/components/data/EmptyState";
import { StatusChip } from "@/components/data/StatusChip";
import { keyId } from "@/components/threads/model";
import { ThreadBadge } from "@/components/threads/ThreadBadge";

export interface BrandRow {
  id: string;
  slug: string;
  name: string;
  status: string;
  manager: string | null;
}

/**
 * The brands the person can read (RLS), with a filter and a remark badge on
 * every row (N1, N14). The badge opens the brand's chat over this page and
 * never navigates; what is typed in the filter stays.
 */
export function BrandList({ brands }: { brands: BrandRow[] }) {
  const [filter, setFilter] = useState("");
  const shown = brands.filter((b) =>
    b.name.toLowerCase().includes(filter.trim().toLowerCase()),
  );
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
        <span className="sr-only">Filter brands</span>
        <Search
          aria-hidden="true"
          className="text-muted-foreground absolute left-2.5 size-4"
        />
        <input
          type="search"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          placeholder="Filter brands"
          className="bg-background h-9 w-full rounded-lg border pr-3 pl-8 text-sm"
        />
      </label>
      <ul className="bg-card divide-y rounded-xl border" aria-label="Brands">
        {shown.map((b) => (
          <li
            key={b.id}
            className="group/badge flex items-center gap-3 px-4 py-3"
            data-remark-anchor={keyId({
              recordType: "brand",
              recordId: b.id,
              pageKey: null,
              anchor: null,
            })}
            data-brand-row={b.slug}
          >
            <div className="min-w-0 flex-1">
              <Link
                href={`/brands/${b.slug}`}
                className="font-medium hover:underline"
              >
                {b.name}
              </Link>
              <p className="text-muted-foreground text-xs">
                {b.manager
                  ? `Account manager ${b.manager}`
                  : "No account manager"}
              </p>
            </div>
            <StatusChip enumName="brand_status" value={b.status as never} />
            <ThreadBadge
              recordType="brand"
              recordId={b.id}
              label={b.name}
              startPageKey="brands"
              goTo={`/brands/${b.slug}`}
            />
          </li>
        ))}
        {shown.length === 0 ? (
          <li className="text-muted-foreground px-4 py-6 text-center text-sm">
            No brand matches the filter.
          </li>
        ) : null}
      </ul>
    </div>
  );
}
