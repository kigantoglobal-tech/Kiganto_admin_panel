import { BackLink } from "@/components/layout/BackLink";
import { Check, Circle } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import {
  istToday,
  one,
  type SearchParams,
  UUID,
} from "@/app/(app)/decisions/_lib/registers";
import { loadAlertBadges } from "@/app/(app)/tasks/_shared/alert-badges";
import { writesDailyUpdates } from "@/app/(app)/updates/_lib/access";
import { Cols } from "@/components/data/Cols";
import { ErrorState } from "@/components/data/ErrorState";
import { NoAccess } from "@/components/data/NoAccess";
import { Page, PageHead } from "@/components/data/Page";
import { StatusChip } from "@/components/data/StatusChip";
import { SaidArea } from "@/components/forms/SaidArea";
import type { Me } from "@/lib/auth/me";
import { requireMe } from "@/lib/auth/require-me";
import { enumLabel, type EnumValue, roleLabel } from "@/lib/enums";
import { formatDate, formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { isTop } from "@/lib/top";
import { HrRoleWaits } from "../_components/HrRoleWaits";
import { countedItems } from "../_components/JoinerSetupPanel.schema";
import {
  CapacityForm,
  PersonForm,
  PrivateForm,
  TickItem,
} from "../_components/PeopleForms";
import {
  Card,
  LeaveList,
  personAnchor,
  PersonBadges,
  TabLinks,
} from "../_components/PeopleParts";
import {
  LEAVE_LIMIT,
  loadJoining,
  loadLeave,
  loadManagers,
  loadOtherHr,
  loadPerson,
  loadPrivate,
  loadReach,
  loadWork,
  type PersonReach,
  WORK_LIMIT,
} from "../_lib/data";
import {
  hrSetsManager,
  keepsRecords,
  MANAGING_ROLES,
  type PersonDetail,
  seesLeavers,
  weekdaysText,
} from "../_lib/model";
import { PersonReviews } from "./_components/ReviewTabs";

export const metadata: Metadata = { title: "Person · Kiganto OS" };

function Facts({ facts }: { facts: [string, ReactNode][] }) {
  return (
    <dl className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,170px),1fr))] gap-x-6 gap-y-3 text-sm">
      {facts.map(([label, value]) => (
        <div key={label} className="min-w-0">
          <dt className="text-muted-foreground">{label}</dt>
          <dd className="break-words">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function Refused({ title, children }: { title: string; children: ReactNode }) {
  return <NoAccess title={title}>{children}</NoAccess>;
}

/**
 * /people/[id] (docs/09 §4): one person. Everyone reads About and Work;
 * Joining and Leave are for the person, their managers, HR, the Founder and
 * the Business Head; Private details is HR's alone (docs/04 §5). The tabs only
 * hide what the database would refuse anyway.
 */
export default async function PersonPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: SearchParams;
}) {
  const me = await requireMe();
  const { id } = await params;
  const person = UUID.test(id) ? await loadPerson(id) : null;
  if (person === "error")
    return (
      <ErrorState description="The person could not be loaded. Try again in a moment." />
    );
  if (person === null)
    return (
      <NoAccess
        title="No such person"
        actions={
          <BackLink
            href="/people"
            className="text-link text-sm font-medium underline underline-offset-4"
          >
            Back to People
          </BackLink>
        }
      >
        This person is not in the directory.
      </NoAccess>
    );
  const isHr = me.role === "hr";
  const reach = await loadReach(person.id);
  const base = `/people/${person.id}`;
  const tabs = [
    { id: "about", label: "About", href: base, show: true },
    { id: "work", label: "Work", href: `${base}?tab=work`, show: true },
    {
      id: "joining",
      label: "Joining",
      href: `${base}?tab=joining`,
      // The Portal Admin and an item's owner see their items (RLS).
      show: reach.sees || reach.items,
    },
    {
      id: "leave",
      label: "Leave",
      href: `${base}?tab=leave`,
      show: reach.sees,
    },
    {
      id: "reviews",
      label: "Reviews",
      href: `${base}?tab=reviews`,
      // A reviewer who is not above the person any more still reads theirs (RLS).
      show: reach.sees || reach.reviews,
    },
    {
      id: "private",
      label: "Private details",
      href: `${base}?tab=private`,
      show: isHr,
    },
  ];
  const query = await searchParams;
  const asked = one(query.tab);
  const review = one(query.review) ?? null;
  const tab = tabs.find((t) => t.id === asked)?.id ?? "about";
  const alerts = isHr ? await loadAlertBadges("person", [person.id]) : null;

  return (
    <Page>
      <header data-remark-anchor={personAnchor(person.id)}>
        <PageHead
          title={person.name}
          lede={[
            person.designation,
            roleLabel(person.role),
            person.department?.name,
          ]
            .filter(Boolean)
            .join(" · ")}
          actions={
            <>
              <StatusChip
                enumName="employment_status"
                value={person.employment_status}
              />
              <PersonBadges
                person={person}
                alert={alerts?.get(person.id)}
                show={isHr}
              />
            </>
          }
        >
          <TabLinks
            label="Profile tabs"
            tabs={tabs.filter((t) => t.show)}
            current={tab}
          />
        </PageHead>
      </header>
      {tab === "work" ? (
        <WorkTab person={person} reach={reach} role={me.role} />
      ) : tab === "joining" ? (
        <JoiningTab person={person} reach={reach} isHr={isHr} />
      ) : tab === "leave" ? (
        reach.sees ? (
          <PersonLeaveTab
            person={person}
            mine={person.id === me.person.id}
            hr={keepsRecords(me.role)}
          />
        ) : (
          <Refused title="This leave is not shared with you">
            Leave is for the person, their managers and HR.
          </Refused>
        )
      ) : tab === "reviews" ? (
        <PersonReviews
          person={person}
          asked={review && UUID.test(review) ? review : null}
        />
      ) : tab === "private" ? (
        isHr ? (
          <PrivateTab person={person} own={person.id === me.person.id} />
        ) : (
          <Refused title="Private details are for HR only">
            Nobody else reads them, the Founder and the Business Head included.
          </Refused>
        )
      ) : (
        <AboutTab person={person} me={me} reach={reach} />
      )}
    </Page>
  );
}

async function AboutTab({
  person,
  me,
  reach,
}: {
  person: PersonDetail;
  me: Me;
  reach: PersonReach;
}) {
  const facts: [string, ReactNode][] = [
    ["Full name", person.full_name],
    ["Work email", person.work_email],
    ["Work phone", person.work_phone ?? "Not recorded"],
    ["Role", roleLabel(person.role)],
    ["Unit", person.unit?.name ?? "Not recorded"],
    ["Department", person.department?.name ?? "No department"],
    [
      "Manager",
      person.manager ? (
        <Link
          href={`/people/${person.manager.id}`}
          className="underline-offset-4 hover:underline"
        >
          {person.manager.name}
        </Link>
      ) : (
        "No manager"
      ),
    ],
    ["Location", person.location ?? "Not recorded"],
    ["Joined", formatDate(person.joined_on, { missing: "Not recorded" })],
  ];
  // HR's record keeping: not for everyone who opens the directory.
  if (reach.sees)
    facts.push(
      ["Employee code", person.employee_code ?? "Not recorded"],
      [
        "Employment type",
        person.employment_type
          ? enumLabel("employment_type", person.employment_type)
          : "Not recorded",
      ],
      [
        "Probation ends",
        formatDate(person.probation_ends_on, { missing: "Not recorded" }),
      ],
    );
  if (seesLeavers(me.role))
    facts.push([
      "Last working day",
      formatDate(person.exit_on, { missing: "Not set" }),
    ]);
  const isHr = me.role === "hr";
  const own = person.id === me.person.id;
  // They also open /admin/people-roles to change people (docs/04 §7).
  const keeps = keepsRecords(me.role);
  const setsManager = isTop(me.role) || hrSetsManager(person.role);
  const canEdit =
    keeps &&
    !own &&
    !isTop(person.role) &&
    person.employment_status !== "exited";
  const managers =
    canEdit && setsManager ? await loadManagers(MANAGING_ROLES) : null;
  return (
    <>
      <SaidArea place="hr-role">
        <HrRoleWaits person={person} />
      </SaidArea>
      <Cols
        main={
          <>
            <Card id="about-details" title="Details">
              <Facts facts={facts} />
            </Card>
            {canEdit ? (
              <Card id="about-edit" title="Edit the record">
                {setsManager && managers === null ? (
                  <p role="status" className="text-sm">
                    The list of managers could not be loaded, so the manager
                    cannot be changed now.
                  </p>
                ) : null}
                <PersonForm
                  id={person.id}
                  managers={managers?.filter((m) => m.id !== person.id) ?? null}
                  writesUpdates={writesDailyUpdates(person.role)}
                  current={{
                    full_name: person.full_name,
                    display_name: person.display_name,
                    designation: person.designation,
                    employee_code: person.employee_code,
                    work_phone: person.work_phone,
                    location: person.location,
                    employment_type: person.employment_type,
                    employment_status:
                      person.employment_status === "exited"
                        ? null
                        : person.employment_status,
                    joined_on: person.joined_on,
                    probation_ends_on: person.probation_ends_on,
                    manager_id: person.manager?.id ?? null,
                    capacity_points_per_week: person.capacity_points_per_week,
                    daily_update_required:
                      person.daily_update_required === true,
                    working_days: person.working_days,
                  }}
                />
              </Card>
            ) : keeps ? (
              <p className="text-muted-foreground text-sm">
                {own
                  ? isHr
                    ? "Another HR person or the Business Head changes your own record."
                    : "Nobody changes their own record."
                  : person.employment_status === "exited"
                    ? "This person has left. Their record stays as it was."
                    : "The Founder's and the Business Head's records are not changed on this page."}
              </p>
            ) : null}
          </>
        }
        side={
          !own && (keeps || reach.manages) ? (
            <Card id="about-move" title="Changing role, or leaving">
              <p className="max-w-prose text-sm">
                Hand over the open work first: tasks, remarks and brands move to
                someone else, and access follows the role at once.
              </p>
              <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
                <li>
                  <Link
                    href={`/handover?person=${person.id}`}
                    className="text-link underline underline-offset-4"
                  >
                    Hand over their work
                  </Link>
                </li>
                {keeps ? (
                  <li>
                    <Link
                      href={`/admin/people-roles?person=${person.id}`}
                      className="text-link underline underline-offset-4"
                    >
                      Role, manager and last day
                    </Link>
                  </li>
                ) : null}
              </ul>
            </Card>
          ) : null
        }
      />
    </>
  );
}

async function WorkTab({
  person,
  reach,
  role,
}: {
  person: PersonDetail;
  reach: PersonReach;
  role: Me["role"];
}) {
  const work = await loadWork(person.id);
  return (
    <Cols
      main={
        work === null ? (
          <ErrorState description="The brands and tasks could not be loaded. Try again in a moment." />
        ) : (
          <Card id="work-tasks" title="Open tasks">
            {work.tasks.length === 0 ? (
              <p className="text-muted-foreground text-sm">
                No open task that you can see.
              </p>
            ) : (
              <ul className="divide-y text-sm">
                {work.tasks.map((t) => (
                  <li
                    key={t.id}
                    className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2"
                  >
                    <Link
                      href={`/tasks/${t.key}`}
                      className="min-w-48 flex-1 break-words underline-offset-4 hover:underline"
                    >
                      {t.key} · {t.title}
                    </Link>
                    <span className="text-muted-foreground">
                      {formatDateTime(t.due_at, { missing: "No due date" })}
                    </span>
                    <StatusChip
                      enumName="task_status"
                      value={t.status as EnumValue<"task_status">}
                    />
                  </li>
                ))}
              </ul>
            )}
            {work.cut ? (
              <p role="status" className="text-muted-foreground text-sm">
                Only the first {WORK_LIMIT} are shown.
              </p>
            ) : null}
          </Card>
        )
      }
      side={
        <>
          <Card id="work-week" title="Working week">
            <Facts
              facts={[
                ["Working days", weekdaysText(person.working_days)],
                [
                  "Capacity",
                  person.capacity_points_per_week === null
                    ? "Not recorded"
                    : `${person.capacity_points_per_week} points a week`,
                ],
                [
                  "Daily update",
                  person.daily_update_required === null
                    ? "Not recorded"
                    : person.daily_update_required
                      ? "Required"
                      : "Not required",
                ],
              ]}
            />
            {role === "team_lead" && reach.manages ? (
              <CapacityForm
                id={person.id}
                current={{
                  capacity_points_per_week: person.capacity_points_per_week,
                }}
              />
            ) : null}
            {reach.sees ? (
              <p>
                <Link
                  href={`/kpis?person=${person.id}`}
                  className="text-link text-sm underline underline-offset-4"
                >
                  Open the KPI scorecard
                </Link>
              </p>
            ) : null}
          </Card>
          {work === null ? null : (
            <Card id="work-brands" title="Brands">
              {work.brands.length === 0 ? (
                <p className="text-muted-foreground text-sm">
                  No brand that you can see.
                </p>
              ) : (
                <ul className="flex flex-col gap-1 text-sm">
                  {work.brands.map((b) => (
                    <li key={b.id}>
                      <Link
                        href={`/brands/${b.slug}`}
                        className="underline-offset-4 hover:underline"
                      >
                        {b.name}
                      </Link>
                      <span className="text-muted-foreground">
                        {" "}
                        ·{" "}
                        {enumLabel(
                          "member_role",
                          b.role as EnumValue<"member_role">,
                        )}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          )}
        </>
      }
    />
  );
}

async function JoiningTab({
  person,
  reach,
  isHr,
}: {
  person: PersonDetail;
  reach: PersonReach;
  isHr: boolean;
}) {
  const [joining, record] = await Promise.all([
    loadJoining(person.id),
    isHr ? loadPrivate(person.id) : null,
  ]);
  if (joining === null)
    return (
      <ErrorState description="The joining checklist could not be loaded. Try again in a moment." />
    );
  if (!reach.sees && joining.items.length === 0)
    return (
      <Refused title="Nothing here is shared with you">
        The joining checklist is for the person, their managers, HR and whoever
        looks after an item.
      </Refused>
    );
  const counted = countedItems(joining.items);
  const steps = joining.steps.filter((s) => s.required);
  return (
    <Cols
      main={
        <Card id="joining-checklist" title="Joining checklist">
          {isHr ? (
            <p className="text-sm">
              Joining documents:{" "}
              {record === null
                ? "could not be checked"
                : record.details.documents_complete
                  ? "received"
                  : `not all received yet, due ${formatDate(record.documents_due_on, { missing: "on a day not set, there is no joining date" })}`}
              .{" "}
              <Link
                href={`/people/${person.id}?tab=private`}
                className="text-link underline underline-offset-4"
              >
                Open private details
              </Link>
            </p>
          ) : null}
          {joining.items.length === 0 ? (
            <p className="text-muted-foreground text-sm">
              No checklist was made for this person.
            </p>
          ) : (
            <>
              <p className="text-muted-foreground text-sm">
                {reach.sees
                  ? `${counted.filter((i) => i.done_at).length} of ${counted.length} done`
                  : "Only the items shared with you are listed."}
              </p>
              <ul
                className="flex flex-col gap-2"
                aria-label="Joining checklist"
              >
                {joining.items.map((item) => (
                  <li
                    key={item.id}
                    data-joining-item={item.id}
                    className="flex flex-wrap items-center gap-x-2 text-sm"
                  >
                    {item.can_tick ? (
                      <TickItem
                        id={item.id}
                        item={item.item}
                        done={item.done_at !== null}
                      />
                    ) : item.done_at ? (
                      <Check
                        aria-label="Done"
                        className="text-status-ok size-4"
                      />
                    ) : (
                      <Circle aria-label="Not done" className="size-4" />
                    )}
                    <span
                      className={cn(
                        "min-w-48 flex-1 break-words",
                        item.done_at && "line-through",
                      )}
                    >
                      {item.item}
                    </span>
                    <span className="text-muted-foreground text-xs">
                      {item.owner?.name ?? "Nobody yet"} · due{" "}
                      {formatDate(item.due_on, { missing: "no date" })}
                    </span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </Card>
      }
      side={
        reach.sees ? (
          <Card id="joining-steps" title="Get-started steps">
            {steps.length === 0 ? (
              <p className="text-muted-foreground text-sm">
                No steps were made for this person.
              </p>
            ) : (
              <ul className="flex flex-col gap-1 text-sm">
                {steps.map((s) => (
                  <li key={s.id} className="flex items-center gap-2">
                    {s.done ? (
                      <Check
                        aria-label="Done"
                        className="text-status-ok size-4"
                      />
                    ) : (
                      <Circle aria-label="Open" className="size-4" />
                    )}
                    <span className="flex-1">{s.label}</span>
                    {s.skipped ? (
                      <span className="text-muted-foreground text-xs">
                        skipped
                      </span>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </Card>
        ) : null
      }
    />
  );
}

async function PersonLeaveTab({
  person,
  mine,
  hr,
}: {
  person: PersonDetail;
  mine: boolean;
  hr: boolean;
}) {
  const leave = await loadLeave({ person: person.id });
  if (leave === null)
    return (
      <ErrorState description="The leave could not be loaded. Try again in a moment." />
    );
  return (
    <Card id="person-leave" title="Leave">
      <LeaveList
        rows={leave.rows}
        own={mine}
        hr={hr}
        today={istToday()}
        badges={false}
        named={false}
        empty="No leave was asked for here."
      />
      {leave.cut ? (
        <p role="status" className="text-muted-foreground text-sm">
          Only the latest {LEAVE_LIMIT} are shown.
        </p>
      ) : null}
      {mine ? (
        <p>
          <Link
            href="/people?tab=leave"
            className="text-link text-sm underline underline-offset-4"
          >
            Ask for leave
          </Link>
        </p>
      ) : null}
    </Card>
  );
}

async function PrivateTab({
  person,
  own,
}: {
  person: PersonDetail;
  own: boolean;
}) {
  const [record, otherHr] = await Promise.all([
    loadPrivate(person.id),
    own ? loadOtherHr() : null,
  ]);
  if (record === null)
    return (
      <ErrorState description="The private details could not be loaded. Try again in a moment." />
    );
  return (
    <Card id="private-details" title="Private details">
      <p className="text-muted-foreground max-w-prose text-sm">
        Only HR sees this. Never enter salary, bank, PAN or Aadhaar details
        here.
      </p>
      <PrivateForm
        id={person.id}
        current={record.details}
        ownNote={
          !own
            ? null
            : otherHr === false
              ? "Nobody ticks their own, and there is no other HR person yet, so this stays as it is."
              : "Another HR person ticks this for you."
        }
      />
    </Card>
  );
}
