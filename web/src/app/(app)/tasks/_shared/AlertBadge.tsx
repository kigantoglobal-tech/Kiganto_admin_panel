import { BellRing } from "lucide-react";
import { cn } from "@/lib/utils";
import type { AlertBadgeCount } from "./alert-badges";

/**
 * TODO(P1-T13 frontend): replace with the shared AlertBadge from
 * `@/components/alerts` (with AlertPopover) once it is merged.
 *
 * Until then this shows the open alerts the alert engine raised on the
 * record (public.alert_badges_for, G-16: never computed here), as a word and
 * an icon, not colour alone. With no open alert it shows nothing.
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
  return (
    <span
      role="img"
      aria-label={`${words} on ${label}, highest ${count.severity}`}
      data-alert-badge={count.recordId}
      className={cn(
        "bg-card inline-flex h-7 shrink-0 items-center gap-1 rounded-full border px-2 text-xs font-medium tabular-nums",
        SEVERITY_TEXT[count.severity] ?? "text-muted-foreground border-border",
        className,
      )}
    >
      <BellRing aria-hidden="true" className="size-3.5" />
      <span aria-hidden="true">{count.open}</span>
    </span>
  );
}
