import Link from "next/link";
import { ErrorState } from "@/components/data/ErrorState";
import { ThreadBadge } from "@/components/threads/ThreadBadge";
import { enumLabel } from "@/lib/enums";
import { formatDateTime } from "@/lib/format";
import { leadVersion } from "../_lib/lead-model";
import {
  type MetaLeads,
  ROUTING_LIMIT,
  type Routing,
  type RoutingLead,
} from "../_lib/leads";
import { Enquiry, PossibleDuplicates, TimeLeft } from "./LeadFacts";
import { LeadForms, LeadNotices, MetaAdded } from "./LeadForms";
import { dealHref } from "./Pipeline";

/** One fact about a lead, as plain text: an email or a web address in it is not a link. */
function Detail({ label, children }: { label: string; children: string }) {
  return (
    <div className="flex min-w-0 flex-col">
      <dt className="text-muted-foreground text-xs">{label}</dt>
      <dd className="wrap-anywhere">{children}</dd>
    </div>
  );
}

function Lead({
  lead,
  routing,
  canRoute,
  now,
}: {
  lead: RoutingLead;
  routing: Routing;
  canRoute: boolean;
  now: Date;
}) {
  const { facts } = lead;
  const services = (lead.services_interested ?? []).map(
    (code) =>
      routing.services.find((service) => service.code === code)?.name ?? code,
  );
  return (
    <li
      data-lead={lead.code}
      className="bg-card flex min-w-0 flex-col gap-3 rounded-xl border p-4"
    >
      <div className="group/badge flex flex-wrap items-center gap-2 text-sm">
        <h3 className="min-w-0 font-semibold wrap-anywhere">
          <Link
            href={dealHref(lead.code)}
            className="text-link underline-offset-4 hover:underline"
          >
            {lead.company_name}
          </Link>
        </h3>
        <span className="text-muted-foreground tabular-nums">{lead.code}</span>
        <ThreadBadge
          recordType="opportunity"
          recordId={lead.id}
          label={lead.company_name}
          startPageKey="sales"
          goTo={dealHref(lead.code)}
        />
        {facts && facts.assign_minutes_left !== null ? (
          <TimeLeft
            what="Time to assign"
            dueAt={facts.assign_due_at}
            minutes={facts.assign_minutes_left}
            now={now}
          />
        ) : (
          <span className="text-status-attention">
            Time to assign: not known
          </span>
        )}
      </div>
      <dl className="grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-3">
        <Detail label="Arrived (IST)">
          {formatDateTime(lead.created_at, { now })}
        </Detail>
        <Detail label="Contact">{lead.contact_name ?? "Not given"}</Detail>
        <Detail label="Email">{lead.contact_email ?? "Not given"}</Detail>
        <Detail label="Phone">{lead.contact_phone ?? "Not given"}</Detail>
        <Detail label="Source">
          {[enumLabel("lead_source", lead.source), lead.source_detail]
            .filter(Boolean)
            .join(" · ")}
        </Detail>
        <Detail label="City and services">
          {[lead.city, ...services].filter(Boolean).join(", ") || "Not given"}
        </Detail>
      </dl>
      <Enquiry text={facts?.enquiry ?? null} />
      <PossibleDuplicates duplicates={lead.duplicates} />
      {canRoute ? (
        <LeadForms
          dealRef={{ id: lead.id, code: lead.code }}
          version={leadVersion(lead)}
          owners={routing.owners}
          suggested={lead.duplicates?.deals[0]?.code ?? ""}
          routes
        />
      ) : null}
    </li>
  );
}

const leadsFromMeta = (count: number) =>
  count === 1 ? "1 lead from Meta" : `${count} leads from Meta`;

/** Leads Meta announced that are not in the panel: they are missing here, so somebody has to know (G-10). */
function FromMeta({
  meta,
  canRoute,
}: {
  meta: MetaLeads | null;
  canRoute: boolean;
}) {
  if (meta === null)
    return (
      <p className="text-status-attention text-sm">
        Whether leads from Meta are waiting is not known. Reload the page to try
        again.
      </p>
    );
  const { waiting, lost, newest_at } = meta;
  if (waiting + lost === 0) return null;
  return (
    <div className="flex flex-col items-start gap-2 text-sm" data-meta-leads="">
      <p className="text-status-attention">
        {waiting > 0
          ? `${leadsFromMeta(waiting)} could not be read yet. `
          : null}
        {lost > 0
          ? `${leadsFromMeta(lost)} could not be read and will not come by ${lost === 1 ? "itself" : "themselves"}. `
          : null}
        Look in Meta&apos;s Leads Centre and add what is missing here as a new
        lead.
      </p>
      {canRoute && newest_at ? (
        <MetaAdded count={waiting + lost} newest={newest_at} />
      ) : null}
    </div>
  );
}

/** Leads nobody owns, oldest first (docs/02 F2 step 2; docs/04: lead routing). */
export function RoutingQueue({
  routing,
  canRoute,
  now,
}: {
  routing: Routing | null;
  canRoute: boolean;
  now: Date;
}) {
  return (
    <section
      id="routing"
      aria-labelledby="routing-title"
      className="flex scroll-mt-20 flex-col gap-3"
    >
      <h2 id="routing-title" className="text-base font-semibold">
        Leads to assign
      </h2>
      {routing === null ? (
        <ErrorState description="The leads could not be loaded. Try again in a moment." />
      ) : (
        <LeadNotices>
          <FromMeta meta={routing.meta} canRoute={canRoute} />
          {routing.cut ? (
            <p role="status" className="text-status-attention text-sm">
              Showing the {ROUTING_LIMIT} oldest leads. There are more.
            </p>
          ) : null}
          {routing.leads.length === 0 ? (
            <p className="text-muted-foreground text-sm">
              Every lead has an owner.
            </p>
          ) : (
            <ul aria-label="Leads to assign" className="grid gap-3">
              {routing.leads.map((lead) => (
                <Lead
                  key={lead.id}
                  lead={lead}
                  routing={routing}
                  canRoute={canRoute}
                  now={now}
                />
              ))}
            </ul>
          )}
        </LeadNotices>
      )}
    </section>
  );
}
