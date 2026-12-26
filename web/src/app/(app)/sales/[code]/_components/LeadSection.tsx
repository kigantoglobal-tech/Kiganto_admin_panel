import Link from "next/link";
import { formatDateTime } from "@/lib/format";
import { ActionButton } from "../../_components/ActionButton";
import {
  Enquiry,
  PossibleDuplicates,
  TimeLeft,
} from "../../_components/LeadFacts";
import { LeadForms } from "../../_components/LeadForms";
import { dealHref } from "../../_components/Pipeline";
import type { SalesAccess } from "../../_lib/access";
import type { Deal } from "../../_lib/data";
import { isLead, leadVersion } from "../../_lib/lead-model";
import type { LeadChecks } from "../../_lib/leads";
import type { DealRef } from "../../actions";
import { recordFirstContact, unmarkDuplicate } from "../../lead-actions";
import { Fact, Facts, Section } from "./parts";

/** The lead's first steps (docs/02 F2): owner, first contact, duplicates, disqualify. */
export function LeadSection({
  deal,
  dealRef,
  checks,
  access,
  now,
}: {
  deal: Deal;
  dealRef: DealRef;
  checks: LeadChecks;
  access: SalesAccess;
  now: Date;
}) {
  const { facts, duplicates, original } = checks;
  const open = isLead(deal.stage);
  // Later in the deal only what is still worth knowing is left.
  if (
    !open &&
    !deal.duplicate_of &&
    !facts?.enquiry &&
    // Finance gets no answer about duplicates, so nothing is missing there.
    (duplicates
      ? duplicates.deals.length === 0 && !duplicates.hidden
      : !access.seesContacts)
  )
    return null;
  const version = leadVersion(deal);
  const inTime =
    deal.first_contacted_at && facts
      ? Date.parse(deal.first_contacted_at) <= Date.parse(facts.contact_due_at)
      : null;
  return (
    <Section id="lead" title="Lead">
      {deal.duplicate_of ? (
        <div className="flex flex-col items-start gap-2 text-sm">
          <p className="wrap-anywhere">
            Marked as a duplicate of{" "}
            {original ? (
              <>
                <Link
                  href={dealHref(original.code)}
                  className="text-link underline underline-offset-4"
                >
                  {original.code}
                </Link>{" "}
                {original.company_name}
              </>
            ) : (
              "another deal"
            )}
            . Work goes on there.
          </p>
          {access.assignOwner ? (
            <ActionButton
              label="Not a duplicate"
              action={unmarkDuplicate.bind(null, dealRef, version)}
            />
          ) : null}
        </div>
      ) : null}
      {open ? (
        <Facts>
          {facts && facts.assign_minutes_left !== null ? (
            <Fact label="Owner">
              <TimeLeft
                what="Time to assign"
                dueAt={facts.assign_due_at}
                minutes={facts.assign_minutes_left}
                now={now}
              />
            </Fact>
          ) : null}
          <Fact label="First contact">
            {deal.first_contacted_at ? (
              <>
                {formatDateTime(deal.first_contacted_at, { now })}
                {inTime === null ? "" : inTime ? " · in time" : " · late"}
              </>
            ) : facts && facts.contact_minutes_left !== null ? (
              <TimeLeft
                what="Not made yet"
                dueAt={facts.contact_due_at}
                minutes={facts.contact_minutes_left}
                now={now}
              />
            ) : (
              "Not made yet"
            )}
          </Fact>
        </Facts>
      ) : null}
      {access.edit && open && !deal.first_contacted_at ? (
        <ActionButton
          label="Record first contact now"
          action={recordFirstContact.bind(null, dealRef)}
        />
      ) : null}
      <Enquiry text={facts?.enquiry ?? null} />
      {access.seesContacts ? (
        <PossibleDuplicates duplicates={duplicates} />
      ) : null}
      {access.edit && open && !deal.duplicate_of ? (
        <LeadForms
          dealRef={dealRef}
          version={version}
          owners={null}
          suggested={duplicates?.deals[0]?.code ?? ""}
          routes={access.assignOwner}
        />
      ) : null}
    </Section>
  );
}
