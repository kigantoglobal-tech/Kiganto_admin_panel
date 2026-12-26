import { BellRing } from "lucide-react";
import { AlertBadgeButton } from "@/components/alerts/AlertBadgeButton";
import { cn } from "@/lib/utils";
import type { AlertBadgeCount } from "./alert-badges";

/**
 * The alert badge of a record (docs/03 §5 "Record rows and cards"): the open
 * alerts the alert engine raised on it (public.alert_badges_for, G-16: never
 * computed here), as a word and an icon, not colour alone. Clicking it opens
 * the newest in the middle of the screen, where the others are listed. With
 * no open alert it shows nothing.
 */
export interface AlertBadgeProps {
  /** The name people see, e.g. "KG-1042". */
  label: string;
  /** From loadAlertBadges(); undefined when the record has no open alert. */
  count?: AlertBadgeCount;
  className?: string;
}

const SEVERITY_TEXT: Record<string, string> = {
  critical: "text-status-critical border-status-critical/40",
  high: "text-status-critical border-status-critical/40",
  medium: "text-status-attention border-status-attention/40",
  low: "text-status-info border-status-info/40",
};

export function AlertBadge({ label, count, className }: AlertBadgeProps) {
  if (!count || count.open < 1) return null;
  const words = count.open === 1 ? "1 open alert" : `${count.open} open alerts`;
  const name = `${words} on ${label}, highest ${count.severity}`;
  const look = cn(
    "bg-card inline-flex h-7 shrink-0 items-center gap-1 rounded-full border px-2 text-xs font-medium tabular-nums",
    SEVERITY_TEXT[count.severity] ?? "text-muted-foreground border-border",
    className,
  );
  const inside = (
    <>
      <BellRing aria-hidden="true" className="size-3.5" />
      <span aria-hidden="true">{count.open}</span>
    </>
  );
  return count.alertId ? (
    <AlertBadgeButton
      alertId={count.alertId}
      recordId={count.recordId}
      label={name}
      className={cn(look, "hover:bg-accent")}
    >
      {inside}
    </AlertBadgeButton>
  ) : (
    // A loader that does not say which alert: nothing to open.
    <span
      role="img"
      aria-label={name}
      data-alert-badge={count.recordId}
      className={look}
    >
      {inside}
    </span>
  );
}
