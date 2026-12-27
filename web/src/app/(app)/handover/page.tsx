import type { Metadata } from "next";
import Link from "next/link";
import {
  one,
  type SearchParams,
  UUID,
} from "@/app/(app)/decisions/_lib/registers";
import { EmptyState } from "@/components/data/EmptyState";
import { ErrorState } from "@/components/data/ErrorState";
import { NoAccess } from "@/components/data/NoAccess";
import { ScrollRegion } from "@/components/data/ScrollRegion";
import { requireMe } from "@/lib/auth/require-me";
import { roleLabel } from "@/lib/enums";
import { formatDate, formatDateTime } from "@/lib/format";
import { loadPerson } from "../people/_lib/data";
import { HandoverBoard } from "./_components/HandoverBoard";
import {
  HISTORY_LIMIT,
  loadHandover,
  loadHandoverHistory,
  loadHandoverPeople,
  loadReceivers,
} from "./_lib/data";
import type { HandoverPerson } from "./_lib/model";

export const metadata: Metadata = { title: "Handover · Kiganto OS" };

const TH = "px-3 py-2 font-medium";
const TD = "px-3 py-1.5 align-top";
const LINK = "text-link underline underline-offset-4";

function Refused({ own = false }: { own?: boolean }) {
  return (
    <NoAccess
      title={own ? "Your own work is handed over by your manager" : undefined}
      actions={
        <Link href="/" className={`${LINK} text-sm font-medium`}>
          Go to home
        </Link>
      }
    >
      {own
        ? "Nobody hands over their own work here. Your manager, HR, the Business Head or the Founder does it."
        : "Work is handed over by the person's managers, HR, the Business Head and the Founder."}
    </NoAccess>
  );
}

/**
 * /handover (P4-T09, docs/02 F24): the people whose work the reader may hand
 * over, and with ?person=<id> everything that person holds, to move to others.
 * The database decides who may open it, what is named and what may move
 * (G-04); the messages about a role change or a leaving person link here.
 */
export default async function HandoverPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const me = await requireMe();
  const asked = one((await searchParams).person);
  return (
    <div className="flex flex-col gap-5">
      <h1 className="text-2xl font-semibold">Handover</h1>
      {!asked ? (
        <PeopleList />
      ) : !UUID.test(asked) ? (
        <Refused />
      ) : asked === me.person.id ? (
        <Refused own />
      ) : (
        <OnePerson id={asked} />
      )}
    </div>
  );
}

async function PeopleList() {
  const people = await loadHandoverPeople();
  if (people === null)
    return (
      <ErrorState description="The people could not be loaded. Try again in a moment." />
    );
  if (people.length === 0) return <Refused />;
  const gone = people.filter((p) => p.cannotSignIn);
  const leaving = people.filter((p) => !p.cannotSignIn && p.lastDay !== null);
  const others = people.filter((p) => !p.cannotSignIn && p.lastDay === null);
  return (
    <>
      <p className="text-muted-foreground max-w-prose text-sm">
        When someone leaves, changes team or is away for long, their open work
        moves to someone else. Choose whose work to hand over.
      </p>
      <PeopleTable
        id="handover-gone"
        title="Can no longer sign in, with work still open"
        rows={gone}
      />
      <PeopleTable
        id="handover-leaving"
        title="Leaving"
        rows={leaving}
        lastDay
      />
      <PeopleTable id="handover-others" title="Everyone else" rows={others} />
    </>
  );
}

function PeopleTable({
  id,
  title,
  rows,
  lastDay = false,
}: {
  id: string;
  title: string;
  rows: HandoverPerson[];
  lastDay?: boolean;
}) {
  if (rows.length === 0) return null;
  return (
    <section aria-labelledby={id} className="flex flex-col gap-2">
      <h2 id={id} className="text-base font-semibold">
        {title}
      </h2>
      <ScrollRegion label={`${title}, table`} className="rounded-xl border">
        <table className="w-full text-[13px]" aria-labelledby={id}>
          <thead className="bg-muted/40 text-muted-foreground text-left">
            <tr>
              <th scope="col" className={TH}>
                Person
              </th>
              <th scope="col" className={TH}>
                Role
              </th>
              {lastDay ? (
                <th scope="col" className={TH}>
                  Last working day
                </th>
              ) : null}
              <th scope="col" className={TH}>
                Open
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((p) => (
              <tr key={p.id} data-person={p.id} className="border-t">
                <td className={`${TD} break-words`}>
                  <Link
                    href={`/handover?person=${p.id}`}
                    className={`${LINK} font-medium`}
                  >
                    {p.name}
                  </Link>
                  <span className="text-muted-foreground block text-xs">
                    {p.department ?? "No department"}
                  </span>
                </td>
                <td className={TD}>{roleLabel(p.role)}</td>
                {lastDay ? (
                  <td className={TD}>
                    {formatDate(p.lastDay, { missing: "Not set" })}
                  </td>
                ) : null}
                <td className={TD}>
                  {p.open === 0 ? "Nothing" : `${p.open} open`}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </ScrollRegion>
    </section>
  );
}

async function OnePerson({ id }: { id: string }) {
  const sections = await loadHandover(id);
  if (sections === null)
    return (
      <ErrorState description="The open work could not be loaded. Try again in a moment." />
    );
  if (sections.length === 0) return <Refused />;
  const full = sections.some((s) => s.total !== null);
  const [person, people, receivers, history] = await Promise.all([
    loadPerson(id),
    loadHandoverPeople(),
    loadReceivers(id),
    loadHandoverHistory(id, sections),
  ]);
  if (person === null || person === "error")
    return (
      <ErrorState description="The person could not be loaded. Try again in a moment." />
    );
  const gone =
    person.employment_status === "exited" ||
    people?.find((p) => p.id === id)?.cannotSignIn === true;
  const name = person.name;
  const holds = sections.some(
    (s) => (s.total ?? 0) > 0 || s.records.length > 0,
  );
  return (
    <>
      <div className="flex flex-col gap-1">
        <h2 className="text-xl font-semibold break-words">{name}</h2>
        <p className="text-muted-foreground text-sm">
          {roleLabel(person.role)}, {person.department?.name ?? "no department"}
          {gone
            ? ". Can no longer sign in"
            : person.exit_on
              ? `. Last working day ${formatDate(person.exit_on)}`
              : ""}
          .
        </p>
        <p className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
          <Link href={`/people/${id}`} className={LINK}>
            Open the profile
          </Link>
          <Link href="/handover" className={LINK}>
            Someone else
          </Link>
        </p>
      </div>
      {!full ? (
        <p className="max-w-prose text-sm">
          You see the work you can open, because this person has an open task in
          your department. Their manager hands over the rest.
        </p>
      ) : null}
      {!holds ? (
        <EmptyState title="Nothing to hand over">
          Nothing open is with {name}.
        </EmptyState>
      ) : receivers === null ? (
        <ErrorState description="The people who could take it over could not be loaded. Try again in a moment." />
      ) : (
        <HandoverBoard
          key={id}
          person={{ id, name }}
          sections={sections}
          receivers={receivers}
        />
      )}
      {full ? (
        <section
          aria-labelledby="handover-history"
          className="bg-card flex flex-col gap-2 rounded-xl border p-4"
        >
          <h2 id="handover-history" className="text-base font-semibold">
            Handed over before
          </h2>
          {history === null ? (
            <p role="status" className="text-sm">
              This could not be loaded. Try again in a moment.
            </p>
          ) : history.length === 0 ? (
            <p className="text-muted-foreground text-sm">
              Nothing has been handed over here yet.
            </p>
          ) : (
            <ul className="divide-y">
              {history.map((h) => (
                <li
                  key={`${h.at} ${h.by}`}
                  className="flex flex-col gap-0.5 py-2 text-sm break-words"
                >
                  <span className="text-muted-foreground text-xs">
                    {formatDateTime(h.at)}, {h.by}
                  </span>
                  {h.lines.join(", ")}
                </li>
              ))}
            </ul>
          )}
          {history && history.length >= HISTORY_LIMIT ? (
            <p className="text-muted-foreground text-xs">
              Older ones are in the audit log.
            </p>
          ) : null}
        </section>
      ) : null}
    </>
  );
}
