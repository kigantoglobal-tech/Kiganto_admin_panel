"use client";

import { breadcrumbs, type NavEntry } from "@/lib/nav";
import { BackLink } from "./BackLink";
import { usePlacePath } from "./branch-page";
import { usePageName } from "./page-name";

/**
 * The way back from a record to its list (docs/09 §2), above the page: to the
 * list as it was left. A list has none: its title says where one is, and the
 * menu marks it.
 */
export function Crumbs({ entries }: { entries: readonly NavEntry[] }) {
  const crumbs = breadcrumbs(usePlacePath(), entries, usePageName());
  if (crumbs.length < 2) return null;
  return (
    <nav
      aria-label="Breadcrumb"
      className="min-w-0 max-sm:basis-full sm:flex-1"
    >
      <ol className="text-muted-foreground flex min-w-0 items-center gap-1.5 text-[13px]">
        {crumbs.map((crumb) =>
          crumb.href ? (
            <li key={crumb.label} className="flex min-w-0 items-center gap-1.5">
              <BackLink
                href={crumb.href}
                sameTab={false}
                className="text-link min-w-0 truncate underline-offset-4 hover:underline"
              >
                {crumb.label}
              </BackLink>
              <span aria-hidden="true">/</span>
            </li>
          ) : (
            <li key={crumb.label} aria-current="page" className="truncate">
              {crumb.label}
            </li>
          ),
        )}
      </ol>
    </nav>
  );
}
