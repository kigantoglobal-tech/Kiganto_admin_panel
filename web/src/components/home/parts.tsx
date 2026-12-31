import { CircleAlert } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { Figure, Figures } from "@/components/data/Figures";
import { Section } from "@/components/data/Section";
import { BEHIND_TEXT } from "@/components/threads/behind-text";
import { ThreadBadge } from "@/components/threads/ThreadBadge";
import { buttonVariants } from "@/components/ui/button";
import { humanizeEnumValue } from "@/lib/enums";
import { formatDate, formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { HomeRecord } from "./data";
import {
  amountText,
  hasRemarks,
  keyWords,
  recordHref,
  type TileId,
  type TileTone,
  wordsOf,
} from "./tiles";

/**
 * The building blocks of the role homes (P1-T19): a section, a count tile,
 * and the record rows. Every record row carries its ThreadBadge (G-15), and
 * a count that could not be read says so instead of showing 0 (G-10).
 */

export function HomeSection({
  id,
  title,
  description,
  seeAll,
  children,
  card,
  className,
}: {
  id: string;
  title: string;
  description?: ReactNode;
  /** `button`: as a small button, else as a link. */
  seeAll?: { href: string; label: string; button?: boolean };
  children: ReactNode;
  /** false: what is inside brings its own card (the figures, a list of rows). */
  card?: boolean;
  className?: string;
}) {
  return (
    <Section
      id={`home-${id}-section`}
      headingId={`home-${id}`}
      data-home-section={id}
      title={title}
      lede={description}
      card={card}
      className={className}
      action={
        seeAll ? (
          <Link
            href={seeAll.href}
            className={
              seeAll.button
                ? buttonVariants({ variant: "outline", size: "sm" })
                : "text-link text-sm underline-offset-4 hover:underline focus-visible:underline"
            }
          >
            {seeAll.label}
          </Link>
        ) : null
      }
    >
      {children}
    </Section>
  );
}

/** Words for a section whose data could not be read: never a zero (G-10). */
export function NotLoaded({ what }: { what: string }) {
  return (
    <p
      className="text-muted-foreground flex items-center gap-2 text-sm"
      data-not-loaded=""
    >
      <CircleAlert aria-hidden="true" className="size-4 shrink-0" />
      {what} could not be loaded. Try again in a moment.
    </p>
  );
}

/** A number of a home: the shared Figure, with its key for the tests and the QA check. */
export function CountTile(props: {
  label: string;
  value: number | null;
  /** The list it counts; none when there is no page for it yet. */
  href?: string;
  countKey: string;
  tone?: TileTone;
  more?: boolean;
  note?: string | null;
}) {
  return <Figure {...props} />;
}

export function TileRow({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return <Figures label={label}>{children}</Figures>;
}

function RowList({ label, children }: { label: string; children: ReactNode }) {
  return (
    // A card of its own; inside a card it has no second frame.
    <ul
      aria-label={label}
      className="bg-card divide-y rounded-xl border in-data-card:rounded-none in-data-card:border-0 in-data-card:shadow-none in-data-card:*:px-0"
    >
      {children}
    </ul>
  );
}

/** What a date means is the tile's; a time of midnight is a day, not a moment. */
function atText(at: string, now: Date): string {
  const midnight = new Date(at).getTime() % 86_400_000 === 18.5 * 3_600_000;
  return midnight ? formatDate(at, { now }) : formatDateTime(at, { now });
}

const TONE_TEXT: Readonly<Record<TileTone, string>> = {
  neutral: "text-muted-foreground",
  attention: "text-status-attention font-medium",
  critical: "text-status-critical font-medium",
};

/**
 * The records behind a number (P4-T10): name, the part they are counted under,
 * the day, who has it and the amount. A record without a page of its own is a
 * name without a link; one whose remarks hang on it shows their badge (G-15).
 */
export function RecordRows({
  tile,
  rows,
  now,
  label,
  showKey = true,
  names,
}: {
  tile: TileId;
  rows: readonly HomeRecord[];
  now: Date;
  label: string;
  /** Not when the whole list is of one part. */
  showKey?: boolean;
  names?: Readonly<Record<string, string>>;
}) {
  const words = wordsOf(tile);
  return (
    <RowList label={label}>
      {rows.map((row, i) => {
        const name = row.label ?? humanizeEnumValue(row.type);
        const href = recordHref(row.path);
        const part = showKey && row.key ? keyWords(tile, row.key, names) : null;
        return (
          <li
            key={`${row.id}-${row.key ?? ""}-${i}`}
            data-record={row.id}
            className="group/badge flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-sm"
          >
            <span className="min-w-0 flex-1 basis-48 font-medium wrap-anywhere">
              {href ? (
                <Link
                  href={href}
                  className="text-link underline-offset-4 hover:underline"
                >
                  {name}
                </Link>
              ) : (
                name
              )}{" "}
              {hasRemarks(row.type) ? (
                <span className={BEHIND_TEXT}>
                  <ThreadBadge
                    recordType={row.type}
                    recordId={row.id}
                    label={row.type === "alert" ? `Alert: ${name}` : name}
                    startPageKey="home"
                    goTo={href ?? "/"}
                    follows
                  />
                </span>
              ) : null}
            </span>
            {part ? (
              <span className={cn("text-xs", TONE_TEXT[part.tone])}>
                {part.label}
              </span>
            ) : null}
            {words.amount && row.amount !== null ? (
              <span className="text-xs font-medium tabular-nums">
                {amountText(row.amount, words.amount)}
              </span>
            ) : null}
            {words.none && row.amount === null && !row.missing ? (
              <span className="text-xs">{words.none}</span>
            ) : null}
            {row.missing && words.missing ? (
              <span className="text-xs">{words.missing}</span>
            ) : null}
            {row.at && words.at ? (
              <span className="text-muted-foreground text-xs">
                {words.at} {atText(row.at, now)}
              </span>
            ) : null}
            {row.who && words.who ? (
              <span className="text-muted-foreground text-xs">
                {words.who} {row.who}
              </span>
            ) : null}
          </li>
        );
      })}
    </RowList>
  );
}
