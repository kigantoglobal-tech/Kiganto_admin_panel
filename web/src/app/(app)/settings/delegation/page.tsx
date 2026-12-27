import type { Metadata } from "next";
import Link from "next/link";
import { ErrorState } from "@/components/data/ErrorState";
import { NoAccess } from "@/components/data/NoAccess";
import { requireMe } from "@/lib/auth/require-me";
import { istDateKey } from "@/lib/format";
import { createClient } from "@/lib/supabase/server";
import {
  DelegationForm,
  type PersonOption,
} from "./_components/DelegationForm";
import {
  DelegationList,
  type DelegationRow,
} from "./_components/DelegationList";

export const metadata: Metadata = { title: "Delegation · Kiganto OS" };

/** Roles that may set up cover for someone else (the delegations policies, P1-T17). */
const FOR_OTHERS = new Set(["founder", "business_head", "hr"]);

/**
 * Delegation (docs/02 F17, P1-T17): who covers for whom, and for what, while
 * someone is away. During the dates the delegate gets the person's
 * notifications too (approvals, remarks, alerts, as picked) and can act on
 * their alerts. Cover for approvals also passes on what the person away can
 * see and decide in their team (P1-T03 delegated reach; security L-5), so
 * only the person away, the Founder or the Business Head hands over
 * approvals or alerts (H-1, M-2). Remarks pass copies only: a notification
 * about a record the delegate cannot open arrives as a plain line.
 * The delegations policies and guard decide who may write what.
 */
export default async function DelegationPage() {
  const me = await requireMe();
  if (me.role === "portal_admin") {
    return (
      <NoAccess
        headingLevel={1}
        title="Delegation is not part of the Portal Admin role"
      >
        The Portal Admin looks after the system, not people&apos;s work, so
        cannot set up or take on cover. Ask HR if someone needs it.
      </NoAccess>
    );
  }

  const supabase = await createClient();
  const [delegations, people] = await Promise.all([
    supabase
      .from("delegations")
      .select(
        "id, from_person_id, to_person_id, starts_on, ends_on, covers, created_at",
      )
      .order("ends_on", { ascending: false })
      .limit(200),
    supabase
      .from("people")
      .select("id, full_name, display_name, employment_status, role")
      .neq("employment_status", "exited")
      .order("full_name")
      .limit(1000),
  ]);
  if (delegations.error || people.error) {
    return <ErrorState title="Delegations could not be loaded" />;
  }

  const name = new Map(
    (people.data ?? []).map((p) => [p.id, p.display_name || p.full_name]),
  );
  const options: PersonOption[] = (people.data ?? [])
    .filter((p) => p.role !== "portal_admin")
    .map((p) => ({ id: p.id, name: p.display_name || p.full_name }));
  const today = istDateKey(new Date());
  const forOthers = FOR_OTHERS.has(me.role);
  const rows: DelegationRow[] = (delegations.data ?? []).map((d) => ({
    id: d.id,
    fromName: name.get(d.from_person_id) ?? "Someone who has left",
    toName: name.get(d.to_person_id) ?? "Someone who has left",
    startsOn: d.starts_on,
    endsOn: d.ends_on,
    covers: d.covers ?? [],
    mineAway: d.from_person_id === me.person.id,
    mineCover: d.to_person_id === me.person.id,
    canEnd:
      d.ends_on >= today && (d.from_person_id === me.person.id || forOthers),
  }));

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold">Delegation</h1>
        <p className="text-muted-foreground max-w-prose text-sm">
          While you are away, someone else gets your approvals, remarks or
          alerts, as you pick. Cover for approvals lets them see and decide what
          you can see in your team, for the dates you choose, so pick someone
          you trust with it. Remarks and alerts about a record they cannot open
          reach them without its content. While a Team Lead is away, their
          team&apos;s leave requests go to the Business Head and HR, and so do
          its access requests if nobody covers approvals. Access requests are on{" "}
          <Link
            href="/access-requests"
            className="text-link underline underline-offset-4"
          >
            Access requests
          </Link>
          .
        </p>
      </div>
      <section aria-labelledby="new-heading" className="flex flex-col gap-3">
        <h2 id="new-heading" className="text-lg font-semibold">
          Set up cover
        </h2>
        <DelegationForm
          me={{
            id: me.person.id,
            name: me.person.display_name || me.person.full_name,
          }}
          forOthers={forOthers}
          noSelfCover={me.role === "hr"}
          fullCoverForOthers={
            me.role === "founder" || me.role === "business_head"
          }
          people={options}
          today={today}
        />
      </section>
      <section aria-labelledby="list-heading" className="flex flex-col gap-3">
        <h2 id="list-heading" className="text-lg font-semibold">
          Cover you can see
        </h2>
        <DelegationList rows={rows} today={today} />
      </section>
    </div>
  );
}
