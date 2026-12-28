import Link from "next/link";
import { Section } from "@/components/data/Section";
import { roleLabel } from "@/lib/enums";
import { formatDate } from "@/lib/format";
import type { NotSignedIn } from "../_lib/data";
import { joinedText } from "../_lib/model";

const HERE = "/admin/people-roles";
const SHOWN = 6;

function People({
  rows,
  today,
}: {
  rows: readonly NotSignedIn[];
  today: string;
}) {
  return (
    <ul role="list" className="divide-y">
      {rows.map((row) => (
        <li
          key={row.id}
          data-not-signed-in={row.id}
          className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 py-2.5 first:pt-0 last:pb-0"
        >
          <span className="max-w-full min-w-0 text-sm wrap-anywhere">
            <Link
              href={`${HERE}?person=${row.id}`}
              className="font-medium underline-offset-4 hover:underline"
            >
              {row.email}
            </Link>
            <span className="text-muted-foreground block text-[13px]">
              {row.name}, {roleLabel(row.role)}
            </span>
          </span>
          <span className="text-muted-foreground text-[13px]">
            {joinedText(row.joined_on, today, formatDate)}
          </span>
        </li>
      ))}
    </ul>
  );
}

/**
 * Where the prototype has pending sign-ins (P:1491): the people with a record
 * and a role who never signed in. An address without a record is refused and
 * not kept, so there is no list of those.
 */
export function NotSignedInYet({
  rows,
  today,
}: {
  /** Null: could not be read. */
  rows: readonly NotSignedIn[] | null;
  today: string;
}) {
  return (
    <Section id="not-signed-in" title="Not signed in yet">
      {rows === null ? (
        <p role="status" className="text-muted-foreground text-sm">
          Who has not signed in yet could not be loaded. Try again in a moment.
        </p>
      ) : rows.length === 0 ? (
        <p className="text-muted-foreground text-sm">
          Everybody with a role has signed in.
        </p>
      ) : (
        <>
          <People rows={rows.slice(0, SHOWN)} today={today} />
          {rows.length > SHOWN ? (
            <details>
              <summary className="text-link cursor-pointer text-sm">
                {rows.length - SHOWN} more
              </summary>
              <div className="mt-2 border-t pt-2.5">
                <People rows={rows.slice(SHOWN)} today={today} />
              </div>
            </details>
          ) : null}
        </>
      )}
    </Section>
  );
}

/** What the panel does with an account, in the words of today (P:1496; docs/02 F1, docs/04 §1 and §7). */
export function PanelRules({ domains }: { domains: readonly string[] }) {
  const accounts =
    domains.length > 0
      ? `Google accounts of ${domains.join(" and ")}`
      : "the company's Google accounts";
  const rules: [string, string][] = [
    [
      "Company accounts only.",
      `Sign-in accepts ${accounts}; anything else is refused.`,
    ],
    [
      "One record for each email.",
      "Role, department, unit and manager come from that record, never from the wording of the address.",
    ],
    [
      "No record, no access.",
      "An account without a record opens nothing, and its address is not kept.",
    ],
    [
      "One lead for each department.",
      "Handoffs, approvals and alerts of the department go to them. Who leads what shows it.",
    ],
    [
      "Brands by assignment.",
      "People see the brands their department works for, or whose team they are in.",
    ],
    [
      "Nobody changes their own.",
      "Role, place, manager and last day are changed by somebody else, and whoever becomes HR is approved by the Founder.",
    ],
    [
      "No platform passwords.",
      "Meta, Google and social accounts are connected under Integrations. Nobody can read a stored key here.",
    ],
    [
      "Leavers lose access.",
      "It ends by itself after their last working day, or at once when they have already left.",
    ],
  ];
  return (
    <Section id="panel-rules" title="Rules the panel applies">
      <ul role="list" className="divide-y text-sm">
        {rules.map(([name, words]) => (
          <li key={name} className="py-2.5 first:pt-0 last:pb-0">
            <span className="font-medium">{name}</span>{" "}
            <span className="text-muted-foreground text-[13px]">{words}</span>
          </li>
        ))}
      </ul>
    </Section>
  );
}
