import Link from "next/link";
import { enumLabel } from "@/lib/enums";
import {
  type Duplicates,
  moreText,
  reasonsText,
  timeLeft,
} from "../_lib/lead-model";
import { dealHref } from "./Pipeline";

/** The working time left of a step, or how late it is. */
export function TimeLeft({
  what,
  dueAt,
  minutes,
  now,
}: {
  what: string;
  dueAt: string;
  minutes: number;
  now: Date;
}) {
  const { text, late } = timeLeft(dueAt, minutes, now);
  return (
    <span
      className={late ? "text-status-critical font-medium" : "font-medium"}
      data-late={late}
    >
      {what}: {text}
    </span>
  );
}

/** What a stranger wrote in a form: plain text. A web address in it is not a link. */
export function Enquiry({ text }: { text: string | null }) {
  if (!text) return null;
  return (
    <div className="flex flex-col gap-0.5 text-sm">
      <p aria-hidden="true" className="text-muted-foreground text-xs">
        What they wrote
      </p>
      <p
        role="group"
        aria-label="What they wrote"
        // Focusable, so a long text scrolls from the keyboard too.
        tabIndex={0}
        className="max-h-60 overflow-y-auto wrap-anywhere whitespace-pre-wrap"
      >
        {text}
      </p>
    </div>
  );
}

/** Deals that look like this lead. Nothing is merged: a person decides. */
export function PossibleDuplicates({
  duplicates,
}: {
  duplicates: Duplicates | null;
}) {
  if (duplicates === null)
    return (
      <p className="text-status-attention text-sm">
        Possible duplicates could not be looked up. Reload the page to try
        again.
      </p>
    );
  const { deals, hidden } = duplicates;
  if (deals.length === 0 && !hidden) return null;
  const more = moreText(duplicates);
  return (
    <div className="flex flex-col gap-1 text-sm" data-duplicates="">
      <p className="text-status-attention font-medium">Possible duplicate</p>
      {deals.length > 0 ? (
        <ul className="flex flex-col gap-1">
          {deals.map((deal) => (
            <li key={deal.code} className="wrap-anywhere">
              <Link
                href={dealHref(deal.code)}
                className="text-link underline underline-offset-4"
              >
                {deal.code}
              </Link>{" "}
              {deal.company_name} · {enumLabel("opp_stage", deal.stage)} ·{" "}
              {reasonsText(deal.reasons)}
            </li>
          ))}
          {more ? <li>{more}</li> : null}
        </ul>
      ) : null}
      {hidden ? (
        <p>
          {deals.length > 0 ? "There is also a" : "There is a"} deal you cannot
          see that may be the same. Ask Sales Operations.
        </p>
      ) : null}
    </div>
  );
}
