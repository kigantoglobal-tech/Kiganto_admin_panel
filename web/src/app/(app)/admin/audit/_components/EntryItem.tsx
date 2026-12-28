import Link from "next/link";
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

/** So many changed fields are shown at once; an entry with more folds the rest. */
const SHOWN = 4;

/** One entry of the log: the sentence, what changed, and the way to the record. */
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

  return (
    <li
      data-entry={entry.id}
      className="bg-card flex min-w-0 flex-col gap-2 rounded-xl border p-3 text-sm"
    >
      <p className="break-words">
        <span className="font-medium">{actor}</span>
        {entry.actor_role ? (
          <span className="text-muted-foreground">
            {" "}
            ({roleLabel(entry.actor_role)})
          </span>
        ) : null}{" "}
        {actionText(entry)}
      </p>
      <p className="text-muted-foreground break-words">
        {formatDateTime(entry.at, { now })}
        {entry.source ? ` · in the ${entry.source}` : ""}
        {typeof entry.ip === "string"
          ? ` · from the address ${entry.ip.replace(/\/(32|128)$/, "")}`
          : ""}
        {link ? (
          <>
            {" · "}
            <Link
              href={link.href}
              className="text-link underline underline-offset-4"
            >
              Open {link.name}
            </Link>
          </>
        ) : null}
      </p>
      {own ? (
        <ul className="flex flex-col gap-1">
          {own.map((line) => (
            <li key={line} className="break-words">
              {line}
            </li>
          ))}
        </ul>
      ) : null}
      {shown.length > 0 ? <Fields fields={shown} /> : null}
      {folded.length > 0 ? (
        <details>
          <summary className="cursor-pointer">
            {isUpdate
              ? `${folded.length} more ${folded.length === 1 ? "field" : "fields"}`
              : entry.after
                ? "What was entered"
                : "What it held"}
            <span className="sr-only"> of {what}</span>
          </summary>
          <div className="mt-2">
            <Fields fields={folded} />
          </div>
        </details>
      ) : null}
      {hidden.length > 0 ? (
        <p className="text-muted-foreground break-words">
          Hidden here: {hidden.join(", ")}.
        </p>
      ) : null}
      {also.length > 0 ? (
        <p className="text-muted-foreground break-words">
          Changed along, and not recorded by itself: {also.join(", ")}.
        </p>
      ) : null}
    </li>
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
