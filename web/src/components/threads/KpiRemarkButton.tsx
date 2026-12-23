"use client";

import { ThreadBadge } from "./ThreadBadge";

/**
 * The speech-bubble button in the corner of a KPI tile (docs/03 §2 Remarks on
 * a KPI, N19): a ThreadBadge on record_type 'kpi', the scorecard owner and
 * `kpi:<code>`. The tile itself still opens "How it is measured".
 */
export function KpiRemarkButton({
  ownerId,
  code,
  label,
  startPageKey,
  className,
}: {
  /** Whose scorecard: the person (or department or unit). */
  ownerId: string;
  /** The KPI code, e.g. "EMP-01". */
  code: string;
  /** The KPI's label as remarks store it: "<KPI name> · <person>". */
  label: string;
  startPageKey: string;
  className?: string;
}) {
  return (
    <ThreadBadge
      recordType="kpi"
      recordId={ownerId}
      anchor={`kpi:${code}`}
      label={label}
      startPageKey={startPageKey}
      variant="kpi"
      className={className}
    />
  );
}
