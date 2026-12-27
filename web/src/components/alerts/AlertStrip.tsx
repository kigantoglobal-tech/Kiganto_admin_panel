import { StatusChip } from "@/components/data/StatusChip";
import { keyId } from "@/components/threads/model";
import { ThreadBadge } from "@/components/threads/ThreadBadge";
import type { EnumValue } from "@/lib/enums";
import { formatDateTime } from "@/lib/format";
import { AlertLink } from "./AlertLink";

export interface StripAlert {
  id: string;
  title: string;
  detail: string;
  severity: EnumValue<"severity">;
  state: EnumValue<"alert_state">;
  first_seen_at: string;
}

/** What the strip shows at once; the rest is one press away. */
const SHOWN = 3;

/**
 * The alert strip of a record page (docs/03 §5, docs/09 §5): the open alerts on
 * this record, each opening its window over the page. The engine raised them
 * (G-16). Nothing at all when there are none.
 */
export function AlertStrip({
  label,
  alerts,
  hrefOf,
  pageKey,
}: {
  /** "Alerts on this task". */
  label: string;
  alerts: readonly StripAlert[];
  /** The page as it is now, with ?alert=. */
  hrefOf: (alertId: string) => string;
  /** The page_key a remark on an alert starts with. */
  pageKey: string;
}) {
  if (alerts.length === 0) return null;
  const row = (alert: StripAlert) => {
    const href = hrefOf(alert.id);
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
          className="min-w-0 flex-1 basis-48 underline-offset-4 hover:underline"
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
          startPageKey={pageKey}
          goTo={href}
          place="Alerts"
        />
      </li>
    );
  };
  const more = alerts.slice(SHOWN);
  return (
    <section
      aria-label={label}
      data-alert-strip
      className="bg-card rounded-xl border"
    >
      <ul className="divide-y">{alerts.slice(0, SHOWN).map(row)}</ul>
      {more.length > 0 ? (
        <details className="border-t">
          <summary className="cursor-pointer px-4 py-2 text-sm font-medium">
            {more.length} more {more.length === 1 ? "alert" : "alerts"}
          </summary>
          <ul className="divide-y border-t">{more.map(row)}</ul>
        </details>
      ) : null}
    </section>
  );
}
