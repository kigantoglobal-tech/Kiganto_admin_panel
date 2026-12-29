import { BackLink } from "@/components/layout/BackLink";
import { Plus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import {
  one,
  type SearchParams,
  UUID,
} from "@/app/(app)/decisions/_lib/registers";
import { loadOpenWork } from "@/app/(app)/handover/_lib/data";
import { countText } from "@/app/(app)/handover/_lib/model";
import { HrRoleWaits } from "@/app/(app)/people/_components/HrRoleWaits";
import { Card } from "@/app/(app)/people/_components/PeopleParts";
import {
  loadDirectory,
  loadPerson,
  PEOPLE_LIMIT,
} from "@/app/(app)/people/_lib/data";
import {
  type DirectoryFilters,
  filterDirectory,
  MANAGING_ROLES,
  type PersonDetail,
  seesLeavers,
} from "@/app/(app)/people/_lib/model";
import { Cols } from "@/components/data/Cols";
import { EmptyState } from "@/components/data/EmptyState";
import { ErrorState } from "@/components/data/ErrorState";
import { FilterBar } from "@/components/data/FilterBar";
import { NoAccess } from "@/components/data/NoAccess";
import { Page, PageHead } from "@/components/data/Page";
import { pillClass } from "@/components/data/pill";
import { Section } from "@/components/data/Section";
import { StatusChip } from "@/components/data/StatusChip";
import { Table, Td, Th } from "@/components/data/Table";
import { SaidArea } from "@/components/forms/SaidArea";
import { buttonVariants } from "@/components/ui/button";
import type { Me } from "@/lib/auth/me";
import { requireMe } from "@/lib/auth/require-me";
import {
  APP_ROLES,
  type AppRole,
  ENUM_VALUES,
  enumLabel,
  roleLabel,
} from "@/lib/enums";
import { formatDate, formatDateTime, istDateKey } from "@/lib/format";
import { worksForClients } from "@/lib/units";
import {
  EndGrantButton,
  ExitForm,
  PlaceForm,
  RemitForm,
} from "./_components/PeopleRolesForms";
import { LEADS, LeadsList, OnePost } from "./_components/Leads";
import { NotSignedInYet, PanelRules } from "./_components/SignIns";
import {
  CHANGES_LIMIT,
  loadDomains,
  loadGrants,
  loadLeadPosts,
  loadManagerChoices,
  loadNotSignedIn,
  loadPersonChanges,
  loadUnits,
} from "./_lib/data";
import {
  bringsBack,
  peopleRolesAccess,
  rolesToGive,
  setsManager,
  setsPlace,
  whyNot,
} from "./_lib/model";

export const metadata: Metadata = { title: "Access mapping · Kiganto OS" };

const HERE = "/admin/people-roles";
const LINK = "text-link underline underline-offset-4";

/**
 * /admin/people-roles (P4-T09, docs/09 §4): role, unit, department, manager,
 * last working day and access beyond the role, for the Founder, the Business
 * Head and HR as docs/04 §7 lets each of them; the Portal Admin reads it.
 * requireMe() first; the database decides every read and write (G-04).
 */
export default async function PeopleRolesPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const me = await requireMe();
  const params = await searchParams;
  const asked = one(params.person);
  const leads = !asked && one(params.view) === "leads";
  const access = peopleRolesAccess(me.role);
  return (
    <Page>
      <PageHead
        title="Access mapping"
        lede={
          access === "read"
            ? "How a company email becomes a role. Read only for your role."
            : "How a company email becomes a role. A change counts at once and is recorded with who made it."
        }
        actions={
          // Adding somebody is one path, the joiner sheet (F27).
          access === "change" ? (
            <Link href="/people?joiner=new" className={buttonVariants()}>
              <Plus aria-hidden="true" />
              Add a person
            </Link>
          ) : null
        }
      />
      {access === "none" ? (
        <NoAccess
          actions={
            <Link href="/" className={`${LINK} text-sm font-medium`}>
              Go to home
            </Link>
          }
        >
          Roles, departments and managers are set by the Founder, the Business
          Head and HR. You find people in the directory.
        </NoAccess>
      ) : asked ? (
        <OnePerson id={asked} me={me} />
      ) : leads ? (
        <Leads
          me={me}
          department={one(params.department)}
          unit={one(params.unit)}
        />
      ) : (
        <List
          me={me}
          asked={{
            q: one(params.q) ?? "",
            department: one(params.department) ?? "",
            role: one(params.role) ?? "",
            status: one(params.status) ?? "",
          }}
        />
      )}
    </Page>
  );
}

/** People, or who leads what: two views of one page, with how many posts need a look. */
function Views({
  now,
  problems,
}: {
  now: "people" | "leads";
  problems: number;
}) {
  return (
    <nav aria-label="Access mapping" className="flex flex-wrap gap-1">
      {(
        [
          ["people", HERE, "People"],
          [
            "leads",
            LEADS,
            `Who leads what${problems ? ` (${problems} to look at)` : ""}`,
          ],
        ] as const
      ).map(([key, href, label]) => (
        <Link
          key={key}
          href={href}
          aria-current={key === now ? "page" : undefined}
          className={pillClass(key === now)}
        >
          {label}
        </Link>
      ))}
    </nav>
  );
}

const toLookAt = (posts: { problem: string | null }[] | null) =>
  posts?.filter((p) => p.problem).length ?? 0;

async function Leads({
  me,
  department,
  unit,
}: {
  me: Me;
  department?: string;
  unit?: string;
}) {
  const posts = await loadLeadPosts();
  if (posts === null)
    return (
      <ErrorState description="Who leads what could not be loaded. Try again in a moment." />
    );
  const [scope, id] = department
    ? (["department", department] as const)
    : (["unit", unit] as const);
  if (id)
    return (
      <OnePost
        role={me.role}
        post={posts.find((p) => p.scope === scope && p.id === id.toLowerCase())}
      />
    );
  return (
    <>
      <Views now="leads" problems={toLookAt(posts)} />
      <LeadsList posts={posts} role={me.role} />
    </>
  );
}

async function List({
  me,
  asked,
}: {
  me: Me;
  asked: Record<Exclude<keyof DirectoryFilters, "unit">, string>;
}) {
  const [directory, posts, waiting, domains] = await Promise.all([
    loadDirectory(),
    loadLeadPosts(),
    loadNotSignedIn(),
    loadDomains(),
  ]);
  if (directory === null)
    return (
      <ErrorState description="The people could not be loaded. Try again in a moment." />
    );
  const leavers = seesLeavers(me.role);
  const statuses = leavers
    ? ENUM_VALUES.employment_status
    : (["onboarding", "active"] as const);
  const filters: DirectoryFilters = {
    q: asked.q.slice(0, 80),
    department: UUID.test(asked.department) ? asked.department : "",
    role: (APP_ROLES as readonly string[]).includes(asked.role)
      ? asked.role
      : "",
    status: (statuses as readonly string[]).includes(asked.status)
      ? asked.status
      : "",
  };
  const rows = filterDirectory(directory.rows, filters);
  return (
    <>
      <Views now="people" problems={toLookAt(posts)} />
      <Cols
        className="gap-9 lg:gap-x-5"
        main={<NotSignedInYet rows={waiting} today={istDateKey(new Date())} />}
        side={<PanelRules domains={domains} />}
      />
      <Section id="everyone" title="Everyone: email to role" card={false}>
        <FilterBar
          action={HERE}
          label="Find a person"
          search={{
            label: "Search name, email or designation",
            value: filters.q,
          }}
          filters={[
            {
              name: "department",
              label: "Department",
              all: "Every department",
              options: directory.departments.map((d) => ({
                id: d.id,
                label: d.name,
              })),
              value: filters.department,
            },
            {
              name: "role",
              label: "Role",
              all: "Every role",
              options: APP_ROLES.map((role) => ({
                id: role,
                label: roleLabel(role),
              })),
              value: filters.role,
            },
            {
              name: "status",
              label: "Status",
              all: "Everyone here now",
              options: statuses.map((status) => ({
                id: status,
                label: enumLabel("employment_status", status),
              })),
              value: filters.status,
            },
          ]}
          found={rows.length === 1 ? "1 person" : `${rows.length} people`}
        />
        {directory.cut ? (
          <p role="status" className="text-muted-foreground text-sm">
            Only the first {PEOPLE_LIMIT} people were read, so some may be
            missing.
          </p>
        ) : null}
        {rows.length === 0 ? (
          <EmptyState title="Nobody matches">
            Change the search or{" "}
            <Link href={HERE} className={LINK}>
              show everyone
            </Link>
            .
          </EmptyState>
        ) : (
          <Table label="People and roles" stack>
            <thead>
              <tr>
                <Th>Email</Th>
                <Th>Name</Th>
                <Th>Role</Th>
                <Th>Unit and department</Th>
                <Th>Manager</Th>
                <Th>Status</Th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id} data-person={row.id}>
                  <Td l="Email" className="wrap-anywhere">
                    {row.email}
                  </Td>
                  <Td l="Name">
                    <Link
                      href={`${HERE}?person=${row.id}`}
                      className={`${LINK} font-medium`}
                    >
                      {row.name}
                    </Link>
                  </Td>
                  <Td l="Role">{roleLabel(row.role)}</Td>
                  <Td l="Unit and department">
                    <span className="block">
                      {row.unit?.name ?? "Unit not recorded"}
                    </span>
                    <span className="text-muted-foreground block text-[13px]">
                      {row.department?.name ?? "No department"}
                    </span>
                  </Td>
                  <Td l="Manager">{row.manager?.name ?? "No manager"}</Td>
                  <Td l="Status">
                    <StatusChip
                      enumName="employment_status"
                      value={row.status}
                    />
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Section>
    </>
  );
}

async function OnePerson({ id, me }: { id: string; me: Me }) {
  const person = UUID.test(id) ? await loadPerson(id) : null;
  const back = (
    <BackLink href={HERE} className={`${LINK} text-sm font-medium`}>
      Back to everyone
    </BackLink>
  );
  if (person === "error")
    return (
      <ErrorState description="The person could not be loaded. Try again in a moment." />
    );
  if (person === null)
    return (
      <NoAccess title="No such person" actions={back}>
        This person is not in the directory.
      </NoAccess>
    );
  const refusal = whyNot({ id: me.person.id, role: me.role }, person);
  return (
    <>
      <div className="flex flex-col gap-1">
        <h2 className="text-xl font-semibold break-words">{person.name}</h2>
        <p className="text-muted-foreground text-sm break-words">
          {person.work_email}
        </p>
        <p className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
          <Link href={`/people/${person.id}`} className={LINK}>
            Open the profile
          </Link>
          <Link href={HERE} className={LINK}>
            Everyone
          </Link>
        </p>
      </div>
      <SaidArea place="hr-role">
        <HrRoleWaits person={person} />
      </SaidArea>
      {refusal ? (
        <Card id="person-now" title="Role and place">
          <Facts person={person} />
          <p className="max-w-prose text-sm">{refusal}</p>
        </Card>
      ) : (
        <Change person={person} viewer={me.role} />
      )}
      {me.role === "hr" ? null : <Access person={person} me={me} />}
      <Changes id={person.id} />
    </>
  );
}

function Facts({ person }: { person: PersonDetail }) {
  return (
    <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2 lg:grid-cols-4">
      {[
        ["Role", roleLabel(person.role)],
        ["Unit", person.unit?.name ?? "Not recorded"],
        ["Department", person.department?.name ?? "No department"],
        ["Manager", person.manager?.name ?? "No manager"],
      ].map(([label, value]) => (
        <div key={label}>
          <dt className="text-muted-foreground">{label}</dt>
          <dd className="break-words">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

async function Change({
  person,
  viewer,
}: {
  person: PersonDetail;
  viewer: AppRole;
}) {
  const [units, managers, open] = await Promise.all([
    loadUnits(),
    loadManagerChoices(person.id, viewer === "hr" ? MANAGING_ROLES : null),
    loadOpenWork(person.id),
  ]);
  if (units === null || managers === null || open === null || !person.unit)
    return (
      <ErrorState description="The form could not be loaded. Nothing was changed. Try again in a moment." />
    );
  const now = person.manager;
  const work = open
    .filter((s) => s.how !== "follow" && s.how !== "end" && (s.total ?? 0) > 0)
    .map((s) => countText(s.total ?? 0, s))
    .join(", ");
  return (
    <>
      <Card id="person-work" title="Still with them">
        <p className="max-w-prose text-sm break-words">
          {work
            ? `${work}. Hand this over before a change of role or department: afterwards the new manager may not be able to open all of it.`
            : "Nothing open is with this person."}
        </p>
        {work ? (
          <p>
            <Link
              href={`/handover?person=${person.id}`}
              className={`${LINK} text-sm`}
            >
              Hand over their work
            </Link>
          </p>
        ) : null}
      </Card>
      <Card id="person-place" title="Role and place">
        <PlaceForm
          key={person.id}
          id={person.id}
          current={{
            role: person.role,
            unit_id: person.unit.id,
            department_id: person.department?.id ?? null,
            manager_id: now?.id ?? null,
          }}
          roles={rolesToGive(viewer, person.role)}
          units={units}
          managers={
            now && !managers.some((m) => m.id === now.id)
              ? [now, ...managers]
              : managers
          }
          fixed={{
            place: !setsPlace(viewer, person.role),
            manager: !setsManager(viewer, person.role),
          }}
          hrWaits={viewer === "business_head" && person.role !== "hr"}
        />
      </Card>
      <Card id="person-exit" title="Leaving">
        <ExitForm
          key={person.id}
          id={person.id}
          name={person.name}
          current={{
            exit_on: person.exit_on,
            employment_status: person.employment_status,
          }}
          work={work}
          bringsBack={bringsBack(viewer, person.role)}
        />
      </Card>
    </>
  );
}

async function Access({ person, me }: { person: PersonDetail; me: Me }) {
  const top = me.role === "founder" || me.role === "business_head";
  const oversees =
    top &&
    person.role === "operations_head" &&
    person.id !== me.person.id &&
    person.employment_status !== "exited";
  const [grants, units] = await Promise.all([
    loadGrants(person.id),
    oversees ? loadUnits() : [],
  ]);
  return (
    <Card id="person-access" title="Access beyond the role">
      <SaidArea place="grants">
        {grants === null || units === null ? (
          <p role="status" className="text-sm">
            The access could not be loaded. Try again in a moment.
          </p>
        ) : (
          <>
            {grants.length === 0 ? (
              <p className="text-muted-foreground text-sm">
                Only what the role, the department and the teams they are on
                give.
              </p>
            ) : (
              <ul className="divide-y">
                {grants.map((g) => (
                  <li
                    key={g.id}
                    className="flex flex-wrap items-center gap-3 py-2 text-sm"
                  >
                    <span className="min-w-0 flex-1 basis-56 break-words">
                      {g.name ?? `A ${g.scope} you cannot open`}
                      <span className="text-muted-foreground block text-xs">
                        {`${enumLabel("scope_type", g.scope)}, ${g.expires_at ? `until ${formatDate(g.expires_at)}` : "no end"}`}
                        {g.reason ? `. ${g.reason}` : ""}
                      </span>
                    </span>
                    {top ? (
                      <EndGrantButton
                        id={g.id}
                        what={g.name ?? `this ${g.scope}`}
                      />
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
            {oversees ? (
              <>
                <p className="max-w-prose text-sm">
                  By role, an Operations Head oversees every unit but Management
                  and Shared functions. Nothing has to be added for that, and
                  ending one of those units here takes nothing away.
                </p>
                <RemitForm
                  id={person.id}
                  units={units.filter((unit) => !worksForClients(unit.code))}
                />
              </>
            ) : null}
            {top ? (
              <p className="text-muted-foreground max-w-prose text-xs">
                Brands and projects are given through a request, on{" "}
                <Link href="/access-requests" className={LINK}>
                  Access requests
                </Link>
                . Management and Shared functions can be opened for an
                Operations Head only, and end when the role does.
              </p>
            ) : null}
          </>
        )}
      </SaidArea>
    </Card>
  );
}

async function Changes({ id }: { id: string }) {
  const changes = await loadPersonChanges(id);
  return (
    <Card id="person-changes" title="Who changed what">
      {changes === null ? (
        <p role="status" className="text-sm">
          The changes could not be loaded. Try again in a moment.
        </p>
      ) : changes.length === 0 ? (
        <p className="text-muted-foreground text-sm">No change is recorded.</p>
      ) : (
        <ul className="divide-y">
          {changes.map((c, i) => (
            <li
              key={i}
              className="flex flex-col gap-0.5 py-2 text-sm break-words"
            >
              <span className="text-muted-foreground text-xs">
                {formatDateTime(c.changed_at)}, {c.by_name}
              </span>
              <span>
                {c.field}: {c.from_text ? `${c.from_text} to ` : ""}
                {c.to_text ?? "none"}
              </span>
            </li>
          ))}
        </ul>
      )}
      {changes && changes.length >= CHANGES_LIMIT ? (
        <p className="text-muted-foreground text-xs">
          Only the latest {CHANGES_LIMIT} are shown.
        </p>
      ) : null}
    </Card>
  );
}
