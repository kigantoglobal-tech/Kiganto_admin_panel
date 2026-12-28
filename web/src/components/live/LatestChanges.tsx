import Link from "next/link";
import { Section } from "@/components/data/Section";
import { formatDateTime, formatTime, istDateKey } from "@/lib/format";
import { type Change, changeText, loadLatestChanges } from "./latest-changes";

/**
 * "Latest changes" on the Overview of the Founder and the Business Head
 * (Q-49): who, what, where and when, the newest first. It loads by itself;
 * put it in a <Slot>. It is live with the page it stands on (LiveUpdates).
 */
export async function LatestChanges({ now }: { now: Date }) {
  return <LatestChangesList changes={await loadLatestChanges()} now={now} />;
}

export function LatestChangesList({
  changes,
  now,
}: {
  changes: Change[] | null;
  now: Date;
}) {
  return (
    <Section
      id="latest-changes-section"
      headingId="latest-changes"
      data-home-section="latest-changes"
      title="Latest changes"
      lede="What people entered or moved on in the last 7 days, the newest first."
    >
      {changes === null ? (
        <p className="text-muted-foreground text-sm" data-not-loaded="">
          The latest changes could not be loaded. Try again in a moment.
        </p>
      ) : changes.length === 0 ? (
        <p className="text-muted-foreground text-sm">
          Nobody changed anything in the last 7 days.
        </p>
      ) : (
        <ul aria-label="Latest changes" className="divide-y">
          {changes.map((change) => (
            <li
              key={change.id}
              data-change={change.what}
              className="flex min-w-0 items-baseline justify-between gap-3 py-2.5 text-sm first:pt-0 last:pb-0"
            >
              <div className="min-w-0 wrap-anywhere">
                <span className="font-medium">
                  {change.actor ?? "The panel"}
                </span>{" "}
                {changeText(change)}
                <Where change={change} />
              </div>
              <time
                dateTime={change.at}
                className="text-muted-foreground shrink-0 text-xs whitespace-nowrap"
              >
                {istDateKey(change.at) === istDateKey(now)
                  ? formatTime(change.at)
                  : formatDateTime(change.at, { now })}
              </time>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

function Where({ change }: { change: Change }) {
  if (!change.label && !change.place) return null;
  return (
    <span className="text-muted-foreground block text-[13px]">
      {change.label && change.path ? (
        <Link
          href={change.path}
          className="text-link underline-offset-4 hover:underline focus-visible:underline"
        >
          {change.label}
        </Link>
      ) : (
        change.label
      )}
      {change.label && change.place ? " · " : null}
      {change.place}
    </span>
  );
}
