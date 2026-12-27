import {
  CalendarOff,
  CircleAlert,
  CircleCheck,
  Clock,
  Hourglass,
  Minus,
  Palmtree,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { ScrollRegion } from "@/components/data/ScrollRegion";
import { keyId } from "@/components/threads/model";
import { ThreadBadge } from "@/components/threads/ThreadBadge";
import { formatDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import {
  type BoardCell,
  type BoardPerson,
  cellText,
  type DayStatus,
  STATUS_TONE,
} from "../_lib/board";

const ICONS: Readonly<Record<DayStatus, LucideIcon>> = {
  submitted: CircleCheck,
  late: Clock,
  missing: CircleAlert,
  due: Hourglass,
  leave: Palmtree,
  off: CalendarOff,
  not_due: Minus,
};

const TONE_TEXT = {
  ok: "text-status-ok",
  attention: "text-status-attention",
  critical: "text-status-critical",
  info: "text-status-info",
  neutral: "text-muted-foreground",
} as const;

/** The remark label of an update, as the database writes it (threads.record_facts). */
export function updateLabel(person: string, day: string): string {
  const [, , d] = day.split("-");
  const month = formatDate(day, { year: "never" }).split(" ")[2] ?? "";
  return `${person} · daily update ${d} ${month}`;
}

function Cell({
  person,
  cell,
  statusOnly,
  hrefFor,
}: {
  person: BoardPerson;
  cell: BoardCell;
  statusOnly: boolean;
  hrefFor: (updateId: string) => string;
}) {
  const Icon = ICONS[cell.status];
  const { main, detail } = cellText(cell);
  const tone = TONE_TEXT[STATUS_TONE[cell.status]];
  const body = (
    <span className="flex items-start gap-1.5">
      <Icon
        aria-hidden="true"
        className={cn("mt-0.5 size-3.5 shrink-0", tone)}
      />
      <span className="flex flex-col">
        <span className={cn("text-xs font-medium", tone)}>{main}</span>
        {detail ? (
          <span className="text-muted-foreground text-xs">
            <span className="sr-only">, </span>
            {detail}
          </span>
        ) : null}
      </span>
    </span>
  );
  const anchor = cell.updateId
    ? keyId({
        recordType: "daily_update",
        recordId: cell.updateId,
        pageKey: null,
        anchor: null,
      })
    : undefined;
  return (
    <td
      className="group/badge border-t px-2 py-2 align-top"
      data-status={cell.status}
      data-day={cell.day}
      data-remark-anchor={anchor}
    >
      <div className="flex items-start justify-between gap-1">
        {cell.updateId && !statusOnly ? (
          <Link
            href={hrefFor(cell.updateId)}
            className="rounded hover:underline"
          >
            <span className="sr-only">
              Open the update: {person.name}, {formatDate(cell.day)}:{" "}
            </span>
            {body}
          </Link>
        ) : (
          <span>
            <span className="sr-only">
              {person.name}, {formatDate(cell.day)}:{" "}
            </span>
            {body}
          </span>
        )}
        {cell.updateId && !statusOnly ? (
          <ThreadBadge
            recordType="daily_update"
            recordId={cell.updateId}
            label={updateLabel(person.name, cell.day)}
            startPageKey="updates"
            goTo={hrefFor(cell.updateId)}
            place="Daily update · Updates"
          />
        ) : null}
      </div>
    </td>
  );
}

/**
 * The team view (docs/02 F10, docs/09 §4): a row per person, a column per
 * day, each cell submitted, late, "Update not submitted", due, on leave, not
 * a working day (or the holiday's name) or not due, as the database decided.
 * statusOnly is HR's view: no link to the content and no remarks (docs/04 §6).
 */
export function TeamBoard({
  days,
  people,
  caption,
  statusOnly,
  hrefFor,
}: {
  days: readonly string[];
  people: readonly BoardPerson[];
  caption: string;
  statusOnly: boolean;
  hrefFor: (updateId: string) => string;
}) {
  return (
    <ScrollRegion label={caption} className="bg-card rounded-xl border">
      <table className="w-full min-w-[640px] border-collapse text-left text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr>
            <th scope="col" className="px-3 py-2 text-xs font-medium">
              Person
            </th>
            {days.map((day) => (
              <th
                key={day}
                scope="col"
                className="px-2 py-2 text-xs font-medium whitespace-nowrap"
              >
                {formatDate(day)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {people.map((person) => (
            <tr key={person.id} data-person={person.id}>
              <th
                scope="row"
                className="border-t px-3 py-2 align-top font-medium"
              >
                <span className="block">{person.name}</span>
                {person.department ? (
                  <span className="text-muted-foreground block text-xs font-normal">
                    {person.department}
                  </span>
                ) : null}
              </th>
              {days.map((day) => {
                const cell = person.cells.find((c) => c.day === day);
                return cell ? (
                  <Cell
                    key={day}
                    person={person}
                    cell={cell}
                    statusOnly={statusOnly}
                    hrefFor={hrefFor}
                  />
                ) : (
                  <td key={day} className="border-t px-2 py-2" />
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </ScrollRegion>
  );
}
