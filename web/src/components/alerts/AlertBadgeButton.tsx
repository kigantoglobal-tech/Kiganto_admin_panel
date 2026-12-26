"use client";

import type { ReactNode } from "react";
import { useAlertsOptional } from "./AlertsProvider";

/** The alert badge of a record (docs/03 §5): opens its newest alert in the middle of the screen, never navigates. */
export function AlertBadgeButton({
  alertId,
  recordId,
  label,
  className,
  children,
}: {
  alertId: string;
  recordId: string;
  label: string;
  className: string;
  children: ReactNode;
}) {
  const alerts = useAlertsOptional();
  return (
    <button
      type="button"
      aria-label={label}
      data-alert-badge={recordId}
      className={className}
      onClick={(event) => {
        event.preventDefault();
        event.stopPropagation();
        alerts?.openAlert(alertId, { opener: event.currentTarget });
      }}
    >
      {children}
    </button>
  );
}
