import { StatusChip } from "@/components/data/StatusChip";
import type { EnumValue } from "@/lib/enums";
import { formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { AlertLine } from "./AlertLine";

export interface StripAlert {
  id: string;
  title: string;
  detail: string;
  severity: EnumValue<"severity">;
  state: EnumValue<"alert_state">;
  first_seen_at: string;
  /** Whose it is, in front of the title: the brand, on a page of many brands. */
  about?: string | null;
  /** The title of the task it is about. */
  record?: string | null;
}

/** What the strip shows at once, on a phone and else; the rest is one press away. */
const PHONE = 1;
const SHOWN = 4;

const moreWords = (n: number) => `${n} more ${n === 1 ? "alert" : "alerts"}`;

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
  const row = (alert: StripAlert, i: number) => (
    <AlertLine
      key={alert.id}
      id={alert.id}
      title={alert.title}
      about={alert.about}
      record={alert.record}
      detail={alert.detail}
      severity={alert.severity}
      end={`, raised ${formatDateTime(alert.first_seen_at)}.`}
      state={
        alert.state === "open" ? null : (
          <StatusChip enumName="alert_state" value={alert.state} />
        )
      }
      href={hrefOf(alert.id)}
      pageKey={pageKey}
      // Only the worst stands before the title of a phone's page, until "more" is open.
      className={
        i >= PHONE && i < SHOWN
          ? "max-sm:hidden max-sm:group-has-[details[open]]/strip:block"
          : undefined
      }
    />
  );
  const more = alerts.slice(SHOWN);
  const what = alerts.length === 1 && !unread ? "alert" : "alerts";
  return (
    <section
      aria-label={label}
      data-alert-strip
      className="group/strip rounded-xl border border-[color-mix(in_srgb,var(--red)_30%,var(--hl))] bg-[color-mix(in_srgb,var(--red)_5%,var(--s1))] px-4 pt-2 pb-1"
    >
      <p className="text-soft text-[13px] font-medium">
        {unread ? "More than " : ""}
        {alerts.length} {label.replace(/^Alerts/, what)}
      </p>
      <ul className="divide-y">{alerts.slice(0, SHOWN).map(row)}</ul>
      {alerts.length > PHONE ? (
        <details className={cn("border-t", more.length === 0 && "sm:hidden")}>
          <summary className="cursor-pointer py-2 text-[13px] font-medium">
            {more.length > 0 ? (
              <span className="max-sm:hidden">{moreWords(more.length)}</span>
            ) : null}
            <span className="sm:hidden">
              {moreWords(alerts.length - PHONE)}
            </span>
          </summary>
          {more.length > 0 ? (
            <ul className="divide-y border-t">
              {more.map((alert, i) => row(alert, SHOWN + i))}
            </ul>
          ) : null}
        </details>
      ) : null}
    </section>
  );
}
