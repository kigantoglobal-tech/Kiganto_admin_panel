import { Contact, Users } from "lucide-react";
import { EmptyState } from "@/components/data/EmptyState";
import { ErrorState } from "@/components/data/ErrorState";
import { ScrollRegion } from "@/components/data/ScrollRegion";
import type { Me } from "@/lib/auth/me";
import { ENUM_VALUES, enumLabel } from "@/lib/enums";
import { formatDate, formatDateTime, MISSING_LABEL } from "@/lib/format";
import { DeliverablesSection } from "../[slug]/_components/Deliverables";
import { IssuesSection } from "../[slug]/_components/Issues";
import { istToday } from "../../updates/_lib/dates";
import {
  assignsByChoice,
  assignsInArea,
  isHealthStale,
  setsAccountManager,
} from "../_lib/brand";
import {
  type BrandContact,
  type BrandMember,
  type BrandRecord,
  loadAccountManagers,
  loadContacts,
  loadMembers,
  loadPeopleOptions,
  loadTeamChoices,
} from "../_lib/brand-data";
import { AccountReviews } from "./AccountReviews";
import { ArchiveContactForm, EditBrandForm } from "./BrandEditForms";
import {
  ContactForm,
  Disclosure,
  EndMemberForm,
  HealthForm,
  MemberForm,
} from "./BrandForms";
import { Facts, HealthChips, Panel } from "./BrandParts";

/** Overview: health, about the brand, client contacts, and who works on it with the history. */
export async function BrandOverview({
  me,
  brand,
  mayEdit,
  issueParam,
  lineParam,
}: {
  me: Me;
  brand: BrandRecord;
  mayEdit: boolean;
  issueParam?: string;
  /** ?line=<SOW line id> (P2-T04). */
  lineParam?: string;
}) {
  const mayAssign = mayEdit || assignsInArea(me.role);
  const setsManager = mayEdit && setsAccountManager(me.role);
  const byChoice = !mayEdit && assignsByChoice(me.role);
  const [contacts, members, everyone, managers, choices] = await Promise.all([
    loadContacts(me, brand.id),
    loadMembers(me, brand.id),
    mayAssign ? loadPeopleOptions(me) : null,
    setsManager ? loadAccountManagers(me) : null,
    byChoice ? loadTeamChoices(me, brand.id) : null,
  ]);
  const people = !byChoice
    ? everyone
    : choices && everyone
      ? everyone.filter((p) => choices.people.has(p.id))
      : null;
  return (
    <>
      <Health brand={brand} mayEdit={mayEdit} />
      <DeliverablesSection brand={brand} lineParam={lineParam} />
      <IssuesSection brand={brand} mayEdit={mayEdit} issueParam={issueParam} />
      <Panel id="brand-about" title="About the brand">
        <Facts
          items={[
            [
              "Client since",
              formatDate(brand.client_since, {
                missing: "Not recorded",
                year: "always",
              }),
            ],
            [
              "Read first",
              <span key="notes" className="whitespace-pre-wrap">
                {brand.notes?.trim() || "No background notes yet"}
              </span>,
            ],
          ]}
        />
        {!mayEdit ? null : setsManager && managers === null ? (
          <p role="alert" className="text-status-critical text-sm">
            The Account Managers could not be loaded, so the brand cannot be
            edited just now.
          </p>
        ) : (
          <Disclosure label="Edit the brand">
            <EditBrandForm key={brand.id} brand={brand} managers={managers} />
          </Disclosure>
        )}
      </Panel>
      <AccountReviews brand={brand} mayEdit={mayEdit} />
      <Panel id="brand-contacts" title="Client contacts" announces>
        {contacts === null ? (
          <ErrorState description="The client contacts could not be loaded. Try again in a moment." />
        ) : (
          <Contacts
            brandId={brand.id}
            contacts={contacts.contacts}
            seesDetails={contacts.seesDetails}
            mayEdit={mayEdit}
          />
        )}
        {mayEdit ? (
          <Disclosure label="Add a contact">
            <ContactForm
              brandId={brand.id}
              startsPrimary={
                contacts !== null &&
                !contacts.contacts.some((c) => c.is_primary)
              }
            />
          </Disclosure>
        ) : null}
      </Panel>
      <Panel id="brand-members" title="People on this brand">
        {members === null ? (
          <ErrorState description="The people on this brand could not be loaded. Try again in a moment." />
        ) : (
          <MemberTable
            members={members}
            mayAssign={byChoice ? (choices?.members ?? false) : mayAssign}
            today={istToday()}
          />
        )}
        {!mayAssign ? null : people === null ? (
          <p role="alert" className="text-status-critical text-sm">
            The people list could not be loaded, so no one can be added just
            now.
          </p>
        ) : byChoice && people.length === 0 ? (
          <p className="text-muted-foreground text-sm">
            There is nobody you can add to this brand now. A person can join
            once the brand has a contract with a service of their unit.
          </p>
        ) : (
          <Disclosure label="Add a person">
            <MemberForm
              brandId={brand.id}
              people={people}
              // The brand's Account Manager is set on the brand itself (docs/04 §3 note 4).
              roles={ENUM_VALUES.member_role.filter(
                (role) => role !== "account_manager",
              )}
              today={istToday()}
            />
          </Disclosure>
        )}
      </Panel>
    </>
  );
}

export function Health({
  brand,
  mayEdit,
}: {
  brand: BrandRecord;
  mayEdit: boolean;
}) {
  const stale = isHealthStale(brand.health_updated_at);
  return (
    <Panel id="brand-health" title="Health">
      <div className="flex flex-wrap items-center gap-2">
        <HealthChips
          health={brand.health}
          updatedAt={brand.health_updated_at}
        />
        <span className="text-muted-foreground text-sm">
          {brand.health_updated_at
            ? `Last reviewed ${formatDateTime(brand.health_updated_at)}`
            : `Health ${MISSING_LABEL.notReviewed}`}
          {stale && brand.health_updated_at ? ", due every week" : ""}
        </span>
      </div>
      {brand.health !== "green" && brand.health_reason ? (
        <p className="text-sm whitespace-pre-wrap">{brand.health_reason}</p>
      ) : null}
      {mayEdit ? (
        <Disclosure label="Review health">
          <HealthForm brand={brand} />
        </Disclosure>
      ) : null}
    </Panel>
  );
}

const MARKS: readonly [keyof BrandContact, string][] = [
  ["is_primary", "Day-to-day contact"],
  ["is_decision_maker", "Signs off scope and spend"],
  ["is_billing", "Receives invoices"],
  ["is_approver", "Approves creatives"],
  ["receives_daily_report", "Gets the daily report"],
];

export function Contacts({
  brandId,
  contacts,
  seesDetails,
  mayEdit,
}: {
  brandId: string;
  contacts: BrandContact[];
  seesDetails: boolean;
  mayEdit: boolean;
}) {
  if (contacts.length === 0)
    return (
      <EmptyState
        title="No client contacts yet"
        headingLevel={3}
        icon={Contact}
      >
        The people at the client show here once the Account Manager adds them.
      </EmptyState>
    );
  // A hidden detail is never shown as "not given" (G-10).
  const missing = seesDetails ? "Not given" : "Not shown to you";
  const daily = contacts.filter((c) => c.is_primary);
  const list = (
    <ul
      className="bg-card divide-y rounded-xl border"
      aria-label="Client contacts"
    >
      {contacts.map((c) => (
        <li
          key={c.id}
          className="flex flex-col gap-1 px-4 py-3 text-sm"
          data-contact={c.id}
        >
          <p>
            <span className="font-medium">{c.name}</span>
            {c.designation ? (
              <span className="text-muted-foreground"> · {c.designation}</span>
            ) : null}
          </p>
          <p>
            Email{" "}
            {c.email ? (
              <a
                href={`mailto:${encodeURIComponent(c.email)}`}
                className="text-link underline underline-offset-4"
              >
                {c.email}
              </a>
            ) : (
              <span className="text-muted-foreground">{missing}</span>
            )}
            {" · "}Phone{" "}
            {c.phone ?? (
              <span className="text-muted-foreground">{missing}</span>
            )}
          </p>
          <p className="text-muted-foreground text-xs" data-contact-marks="">
            {[
              ...MARKS.filter(([key]) => c[key] === true).map(([, l]) => l),
              c.whatsapp_opt_in
                ? `WhatsApp agreed${
                    c.whatsapp_opt_in_at
                      ? ` ${formatDate(c.whatsapp_opt_in_at)}`
                      : ", date not recorded"
                  }`
                : c.whatsapp_stopped_at
                  ? `Said STOP on WhatsApp on ${formatDate(c.whatsapp_stopped_at)}`
                  : "WhatsApp not agreed",
            ].join(" · ")}
          </p>
          {mayEdit ? (
            <>
              <Disclosure label={`Edit ${c.name}`}>
                <ContactForm brandId={brandId} contact={c} />
              </Disclosure>
              <Disclosure label={`Archive ${c.name}`}>
                <ArchiveContactForm
                  id={c.id}
                  name={c.name}
                  successors={
                    contacts.length > 1 &&
                    daily.length === 1 &&
                    daily[0].id === c.id
                      ? contacts
                          .filter((other) => other.id !== c.id)
                          .map((other) => ({ id: other.id, label: other.name }))
                      : null
                  }
                  last={contacts.length === 1}
                />
              </Disclosure>
            </>
          ) : null}
        </li>
      ))}
    </ul>
  );
  if (daily.length > 0) return list;
  return (
    <>
      <p className="text-sm">
        No day-to-day contact is set.
        {mayEdit ? " Edit a contact and tick that box." : ""}
      </p>
      {list}
    </>
  );
}

export function MemberTable({
  members,
  mayAssign,
  today,
}: {
  members: BrandMember[];
  /** Whose time on the brand the person may end: everybody's, nobody's, or these. */
  mayAssign: boolean | ReadonlySet<string>;
  today: string;
}) {
  const mayChange = (m: BrandMember) =>
    typeof mayAssign === "boolean" ? mayAssign : mayAssign.has(m.id);
  const changes = members.some(mayChange);
  if (members.length === 0)
    return (
      <EmptyState
        title="No one is on this brand yet"
        headingLevel={3}
        icon={Users}
      >
        People appear here when they are added to the brand.
      </EmptyState>
    );
  const past = (m: BrandMember) => m.to_date !== null && m.to_date < today;
  const rows = [...members.filter((m) => !past(m)), ...members.filter(past)];
  const head = ["Person", "Role on the brand", "Department", "From", "To"];
  return (
    <ScrollRegion
      label="People on this brand, scrolls sideways"
      className="bg-card rounded-xl border"
    >
      <table className="w-full text-sm">
        <caption className="sr-only">
          People on this brand, current first, then past
        </caption>
        <thead>
          <tr className="text-muted-foreground border-b text-left text-xs">
            {head.map((label) => (
              <th key={label} scope="col" className="px-4 py-2 font-medium">
                {label}
              </th>
            ))}
            {changes ? (
              <th scope="col" className="px-4 py-2 font-medium">
                Change
              </th>
            ) : null}
          </tr>
        </thead>
        <tbody className="divide-y">
          {rows.map((m) => (
            <tr
              key={m.id}
              data-member={past(m) ? "past" : "current"}
              className={past(m) ? "text-muted-foreground" : undefined}
            >
              <td className="px-4 py-2 font-medium">{m.person}</td>
              <td className="px-4 py-2">{enumLabel("member_role", m.role)}</td>
              <td className="px-4 py-2">{m.department ?? "Not set"}</td>
              <td className="px-4 py-2 tabular-nums">
                {formatDate(m.from_date)}
              </td>
              <td className="px-4 py-2 tabular-nums">
                {m.to_date ? formatDate(m.to_date) : "Current"}
              </td>
              {changes ? (
                <td className="px-4 py-2">
                  {!mayChange(m) ? null : (
                    <Disclosure
                      label={
                        m.to_date
                          ? `Correct ${m.person}'s last day`
                          : `End ${m.person}`
                      }
                    >
                      <EndMemberForm
                        id={m.id}
                        person={m.person}
                        from={m.from_date}
                        ended={m.to_date}
                        today={today}
                      />
                    </Disclosure>
                  )}
                </td>
              ) : null}
            </tr>
          ))}
        </tbody>
      </table>
    </ScrollRegion>
  );
}
