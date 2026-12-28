import Link from "next/link";
import { Td } from "@/components/data/Table";
import { roleLabel } from "@/lib/enums";
import { formatDateTime } from "@/lib/format";
import { entryLink, type Known } from "../_lib/load";
import {
  actionText,
  type Entry,
  entryFields,
  type FieldChange,
  ownWords,
  recordName,
} from "../_lib/words";

/** So many changed fields stand in the row (P:1498); the others open under it. */
const SHOWN = 1;

/** One entry of the log as a row: when, who, and what with its first change and the way to the record. */
export function EntryItem({
  entry,
  known,
  ignored,
  now,
}: {
  entry: Entry;
  known: Known;
  ignored: readonly string[];
  now: Date;
}) {
  const actor = entry.actor_id
    ? (known.names.get(entry.actor_id) ?? "Someone")
    : "A system job or a release";
  const link = entryLink(entry, known);
  const own = ownWords(entry);
  const {
    changes,
    hidden,
    ignored: also,
  } = entryFields(entry, known.names, now, ignored);
  // A changed record shows its fields; one that was added or deleted, only when asked.
  // TODO(user question, 2026-12-26): the address of an entry is shown to everyone who reads the log.
  const isUpdate = entry.before !== null && entry.after !== null;
  const shown = own || !isUpdate ? [] : changes.slice(0, SHOWN);
  const folded = own ? [] : changes.slice(shown.length);
  const what = recordName(entry) ?? `entry ${entry.id}`;

  const act = actionText(entry);
  const rest = folded.length + hidden.length + also.length > 0;
  // A row of a connected Google Sheet is written in somebody's name: the log says that it came from there.
  const from = [
    entry.source ? `in the ${entry.source}` : null,
    typeof entry.ip === "string"
      ? `from the address ${entry.ip.replace(/\/(32|128)$/, "")}`
      : null,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <tr data-entry={entry.id}>
      <Td l="When" className="whitespace-nowrap tabular-nums">
        {formatDateTime(entry.at, { now })}
      </Td>
      <Td l="Who">
        <span className="block font-medium wrap-anywhere">{actor}</span>
        {entry.actor_role ? (
          <span className="text-muted-foreground block text-[13px]">
            {roleLabel(entry.actor_role)}
          </span>
        ) : null}
      </Td>
      <Td l="What">
        <div className="flex min-w-0 flex-col gap-1 wrap-anywhere">
          <p>{act.charAt(0).toUpperCase() + act.slice(1)}</p>
          {own ? (
            <ul className="flex flex-col gap-1">
              {own.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          ) : null}
          {shown.length > 0 ? <Fields fields={shown} /> : null}
          {from || link ? (
            <p className="text-muted-foreground text-[13px]">
              {from}
              {from && link ? " · " : null}
              {link ? (
                <Link
                  href={link.href}
                  className="text-link underline underline-offset-4"
                >
                  Open {link.name}
                </Link>
              ) : null}
            </p>
          ) : null}
          {rest ? (
            <details>
              <summary className="text-muted-foreground cursor-pointer text-[13px]">
                {folded.length === 0
                  ? "What is not shown"
                  : isUpdate
                    ? `${folded.length} more ${folded.length === 1 ? "field" : "fields"}`
                    : entry.after
                      ? "What was entered"
                      : "What it held"}
                <span className="sr-only"> of {what}</span>
              </summary>
              <div className="mt-2 flex flex-col gap-2">
                {folded.length > 0 ? <Fields fields={folded} /> : null}
                {hidden.length > 0 ? (
                  <p className="text-muted-foreground">
                    Hidden here: {hidden.join(", ")}.
                  </p>
                ) : null}
                {also.length > 0 ? (
                  <p className="text-muted-foreground">
                    Changed along, and not recorded by itself: {also.join(", ")}
                    .
                  </p>
                ) : null}
              </div>
            </details>
          ) : null}
        </div>
      </Td>
    </tr>
  );
}

function Fields({ fields }: { fields: FieldChange[] }) {
  return (
    <dl className="flex flex-col gap-1">
      {fields.map((field) => (
        <div key={field.column} className="break-words">
          <dt className="inline font-medium">{field.label}: </dt>
          <dd className="inline break-words">
            {field.hidden ? (
              "changed; the value is hidden"
            ) : field.from !== undefined && field.to !== undefined ? (
              <>
                {field.from}
                <span aria-hidden="true"> → </span>
                <span className="sr-only"> became </span>
                {field.to}
              </>
            ) : (
              (field.to ?? field.from)
            )}
          </dd>
        </div>
      ))}
    </dl>
  );
}
