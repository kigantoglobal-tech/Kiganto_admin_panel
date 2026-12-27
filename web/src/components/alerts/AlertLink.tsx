"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { useAlertsOptional } from "./AlertsProvider";

/**
 * An alert's title in a strip or a list. It is a link to the page with
 * `?alert=` (so it can be opened in a new tab or copied); a plain click opens
 * the alert's window over the page the person is on (docs/03 §2, G-15).
 */
export function AlertLink({
  alertId,
  href,
  className,
  children,
}: {
  alertId: string;
  href: string;
  className?: string;
  children: ReactNode;
}) {
  const alerts = useAlertsOptional();
  return (
    <Link
      href={href}
      className={className}
      onClick={(event) => {
        if (
          !alerts ||
          event.ctrlKey ||
          event.metaKey ||
          event.shiftKey ||
          event.altKey
        )
          return;
        event.preventDefault();
        alerts.openAlert(alertId, { opener: event.currentTarget });
      }}
    >
      {children}
    </Link>
  );
}
