import { Dot } from "@/components/data/Chip";
import { StatusChip } from "@/components/data/StatusChip";
import { keyId } from "@/components/threads/model";
import { ThreadBadge } from "@/components/threads/ThreadBadge";
import { buttonVariants } from "@/components/ui/button";
import { enumLabel, enumTone, type EnumValue } from "@/lib/enums";
import { formatDateTime } from "@/lib/format";
import { AlertLink } from "./AlertLink";

export interface StripAlert {
  id: string;
  title: string;
  detail: string;
  severity: EnumValue<"severity">;
  state: EnumValue<"alert_state">;
  first_seen_at: string;
  /** Whose it is, in front of the title: the brand, on a page of many brands. */
  about?: string | null;
}

/** What the strip shows at once; the rest is one press away. */
const SHOWN = 4;

/**
 * The open alerts of a record, or of a list page (PageAlerts), in a red-tinted
 * box above the page (docs/03 §5, docs/09 §5). Each opens its window over the
 * page. The engine raised them (G-16). Nothing at all when there are none.
 */
export function AlertStrip({
  label,
  alerts,
  hrefOf,
  pageKey,
  more: unread = false,
}: {
  /** "Alerts on this task". */
  label: string;
  alerts: readonly StripAlert[];
  /** The page as it is now, with ?alert=. */
  hrefOf: (alertId: string) => string;
  /** The page_key a remark on an alert starts with. */
  pageKey: string;
  /** There are more than were read: the number is said as "at least". */
  more?: boolean;
}) {
  if (alerts.length === 0) return null;
  const row = (alert: StripAlert) => {
    const href = hrefOf(alert.id);
    const name = alert.about ? `${alert.about}: ${alert.title}` : alert.title;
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
        className="group/badge flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5"
      >
        {/* One link for the whole line; "Open" is its look, not a second way in. */}
        <AlertLink
          alertId={alert.id}
          href={href}
          className="flex min-w-0 flex-1 basis-60 items-center gap-3 rounded-md"
        >
          <span className="min-w-0 flex-1">
            <Dot
              tone={enumTone("severity", alert.severity)}
              className="mr-2 inline-block align-middle"
            />
            <span className="text-sm font-medium">{name}</span>{" "}
            <span className="text-muted-foreground text-[13px]">
              {alert.detail}
              {` ${enumLabel("severity", alert.severity)}, raised ${formatDateTime(alert.first_seen_at)}.`}
            </span>
          </span>{" "}
          <span className={buttonVariants({ variant: "outline", size: "sm" })}>
            Open
          </span>
        </AlertLink>
        {alert.state !== "open" ? (
          <StatusChip enumName="alert_state" value={alert.state} />
        ) : null}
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
  const what = alerts.length === 1 && !unread ? "alert" : "alerts";
  return (
    <section
      aria-label={label}
      data-alert-strip
      className="rounded-xl border border-[color-mix(in_srgb,var(--red)_30%,var(--hl))] bg-[color-mix(in_srgb,var(--red)_5%,var(--s1))] px-4 pt-2 pb-1"
    >
      <p className="text-soft text-[13px] font-medium">
        {unread ? "More than " : ""}
        {alerts.length} {label.replace(/^Alerts/, what)}
      </p>
      <ul className="divide-y">{alerts.slice(0, SHOWN).map(row)}</ul>
      {more.length > 0 ? (
        <details className="border-t">
          <summary className="cursor-pointer py-2 text-[13px] font-medium">
            {more.length} more {more.length === 1 ? "alert" : "alerts"}
          </summary>
          <ul className="divide-y border-t">{more.map(row)}</ul>
        </details>
      ) : null}
    </section>
  );
}
