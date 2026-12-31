import { Users } from "lucide-react";
import Link from "next/link";
import { istToday, UUID } from "@/app/(app)/decisions/_lib/registers";
import { loadAlertBadges } from "@/app/(app)/tasks/_shared/alert-badges";
import { Cols } from "@/components/data/Cols";
import { EmptyState } from "@/components/data/EmptyState";
import { ErrorState } from "@/components/data/ErrorState";
import { FilterBar } from "@/components/data/FilterBar";
import { Section } from "@/components/data/Section";
import { SaidArea } from "@/components/forms/SaidArea";
import { requireMe } from "@/lib/auth/require-me";
import {
  APP_ROLES,
  type AppRole,
  ENUM_VALUES,
  enumLabel,
  roleLabel,
} from "@/lib/enums";
import { isTop } from "@/lib/top";
import {
  HR_LIMIT,
  LEAVE_LIMIT,
  loadDirectory,
  loadFounderCanAnswer,
  loadHrRequests,
  loadLeave,
  loadOtherHr,
  loadPolicies,
  loadRecordMarks,
  loadSwitches,
  PEOPLE_LIMIT,
} from "../_lib/data";
import {
  type DirectoryFilters,
  filterDirectory,
  headcount,
  MANAGING_ROLES,
  policySummaries,
  seesLeavers,
  keepsRecords,
} from "../_lib/model";
import { AskHrForm, AskLeaveForm, AssignPolicyForm } from "./PeopleForms";
import {
  Card,
  DirectoryTable,
  Headcount,
  HrRequestList,
  LeaveList,
  MyPolicies,
  PolicyProgress,
} from "./PeopleParts";

/** The tabs of /people. Each reads as the signed-in person; RLS decides the rows (docs/04 §3). */

function Failed({ what }: { what: string }) {
  return (
    <ErrorState
      description={`${what} could not be loaded. Nothing was changed. Try again in a moment.`}
    />
  );
}

function Cut({ children }: { children: string }) {
  return (
    <p role="status" className="text-muted-foreground text-sm">
      {children}
    </p>
  );
}

const TAKEN_OVER =
  "This is handled in HRMS now. What was asked here before stays below.";

/**
 * `view` comes from two Get started steps: a Team Lead confirms their team
 * (?view=my-team, their department), the Digital Marketing Head the leads of
 * the Agency (?unit=agency, the Team Leads of their own unit). The form shows
 * what was chosen, so a new search starts from there.
 */
export async function DirectoryTab({
  asked,
  view = null,
}: {
  asked: Record<Exclude<keyof DirectoryFilters, "unit">, string>;
  view?: "my-team" | "unit-leads" | null;
}) {
  const me = await requireMe();
  const directory = await loadDirectory();
  if (directory === null) return <Failed what="The people directory" />;
  const leavers = seesLeavers(me.role);
  const filters: DirectoryFilters = {
    q: asked.q.slice(0, 80),
    department: UUID.test(asked.department)
      ? asked.department
      : view === "my-team"
        ? (me.department?.id ?? "")
        : "",
    role: (APP_ROLES as readonly string[]).includes(asked.role)
      ? asked.role
      : view === "unit-leads"
        ? "team_lead"
        : "",
    unit: view === "unit-leads" ? me.unit.id : undefined,
    status:
      ["onboarding", "active"].includes(asked.status) ||
      (leavers && ["on_leave", "notice", "exited"].includes(asked.status))
        ? asked.status
        : "",
  };
  const rows = filterDirectory(directory.rows, filters);
  const badges = me.role === "hr";
  const [alerts, record, waiting] = await Promise.all([
    badges
      ? loadAlertBadges(
          "person",
          rows.map((r) => r.id),
        )
      : new Map(),
    badges ? loadRecordMarks() : null,
    loadLeave("waiting"),
  ]);
  const found = [
    rows.length === 1 ? "1 person" : `${rows.length} people`,
    view === "my-team" && me.department
      ? ` in ${me.department.name}`
      : view === "unit-leads"
        ? ` leading a team in ${me.unit.name}`
        : "",
    directory.cut
      ? `. Only the first ${PEOPLE_LIMIT} people were read, so some may be missing.`
      : "",
  ].join("");
  return (
    <Cols
      main={
        <Section id="master" title="Employee master" card={false}>
          <FilterBar
            action="/people"
            label="Find people"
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
                options: (leavers
                  ? ENUM_VALUES.employment_status
                  : (["onboarding", "active"] as const)
                ).map((status) => ({
                  id: status,
                  label: enumLabel("employment_status", status),
                })),
                value: filters.status,
              },
            ]}
            found={found}
          />
          {rows.length === 0 ? (
            <EmptyState title="Nobody matches" icon={Users}>
              Change the search or{" "}
              <Link href="/people" className="text-link underline">
                show everyone
              </Link>
              .
            </EmptyState>
          ) : (
            <DirectoryTable
              rows={rows}
              alerts={alerts}
              badges={badges}
              record={badges ? (record ?? "unread") : null}
              me={me.person.id}
            />
          )}
        </Section>
      }
      side={
        <>
          <Section id="headcount" title="Headcount by unit">
            <Headcount lines={headcount(directory.rows, directory.units)} />
            {directory.cut ? (
              <Cut>{`Only the first ${PEOPLE_LIMIT} people were counted.`}</Cut>
            ) : null}
          </Section>
          <LeaveToDecide
            waiting={waiting}
            keeps={keepsRecords(me.role)}
            manages={MANAGING_ROLES.includes(me.role)}
          />
        </>
      }
    />
  );
}

/** As many as fit beside the list; the Leave tab has them all. */
const LEAVE_HERE = 5;

/**
 * What waits for the reader, beside the employee master (P:1478). Only for who
 * decides leave: whoever keeps the records, and a manager while something of
 * theirs waits. The database says which ones they may decide.
 */
function LeaveToDecide({
  waiting,
  keeps,
  manages,
}: {
  waiting: Awaited<ReturnType<typeof loadLeave>>;
  keeps: boolean;
  /** Somebody may report to them, so a failed read is said. */
  manages: boolean;
}) {
  const rows = (waiting?.rows ?? []).filter((r) => keeps || r.can_decide);
  if (rows.length === 0 && !keeps && !(manages && waiting === null))
    return null;
  const more = rows.length - LEAVE_HERE;
  return (
    <Section
      id="people-leave"
      title="Leave requests"
      action={
        <Link
          href="/people?tab=leave"
          className="text-link text-sm underline underline-offset-4"
        >
          All leave
        </Link>
      }
    >
      <SaidArea place="people-leave">
        {waiting === null ? (
          <Failed what="The leave requests" />
        ) : (
          <LeaveList
            rows={rows.slice(0, LEAVE_HERE)}
            own={false}
            hr={keeps}
            today={istToday()}
            badges={false}
            empty="Nothing is waiting."
          />
        )}
        {more > 0 ? (
          <p className="text-muted-foreground text-sm">
            {more}
            {waiting?.cut ? " or more" : ""} more in All leave.
          </p>
        ) : null}
      </SaidArea>
    </Section>
  );
}

/** docs/02 F21: a person asks, their manager or HR decides (Q-19: the Business Head or HR while a Team Lead is away). No balances: HRMS has them (Q-09). */
export async function LeaveTab() {
  const me = await requireMe();
  const cancels = keepsRecords(me.role);
  const [mine, waiting, decided, on] = await Promise.all([
    loadLeave({ person: me.person.id }),
    loadLeave("waiting"),
    loadLeave("decided"),
    loadSwitches(),
  ]);
  const badges = me.role === "hr";
  const today = istToday();
  const others =
    waiting === null ||
    decided === null ||
    waiting.rows.length + decided.rows.length > 0;
  const ask = (
    <Card id="leave-ask" title="Ask for leave">
      {on.leave ? (
        <>
          <p className="text-muted-foreground max-w-prose text-sm">
            Your manager decides. If that is a Team Lead who is away, the
            Business Head or HR does. While you are away someone can cover for
            you:{" "}
            <Link
              href="/settings/delegation"
              className="text-link underline underline-offset-4"
            >
              set up cover
            </Link>
            . Leave balances are in HRMS, not here.
          </p>
          <AskLeaveForm />
        </>
      ) : (
        <p className="text-sm">{TAKEN_OVER}</p>
      )}
    </Card>
  );
  const own = (
    <Card id="leave-mine" title="My leave">
      {mine === null ? (
        <Failed what="Your leave" />
      ) : (
        <LeaveList
          rows={mine.rows}
          own
          hr={cancels}
          today={today}
          badges={false}
          empty="You have not asked for leave here."
        />
      )}
    </Card>
  );
  return (
    <div className="flex flex-col gap-5">
      <SaidArea place="leave">
        {/* The form keeps its place in the tree when the first request of somebody else arrives, so what is typed stays. */}
        <Cols
          main={
            <>
              {others ? (
                <Card id="leave-waiting" title="Waiting for a decision">
                  {waiting === null ? (
                    <Failed what="The waiting requests" />
                  ) : (
                    <>
                      <LeaveList
                        rows={waiting.rows}
                        own={false}
                        hr={cancels}
                        today={today}
                        badges={badges}
                        empty="Nothing is waiting."
                      />
                      {waiting.cut ? (
                        <Cut>{`Only the first ${LEAVE_LIMIT} are shown.`}</Cut>
                      ) : null}
                    </>
                  )}
                </Card>
              ) : null}
              {ask}
              {others ? (
                <Card id="leave-decided" title="Decided">
                  {decided === null ? (
                    <Failed what="The decided requests" />
                  ) : (
                    <>
                      <LeaveList
                        rows={decided.rows}
                        own={false}
                        hr={cancels}
                        today={today}
                        badges={badges}
                        empty="Nothing decided yet."
                      />
                      {decided.cut ? (
                        <Cut>{`Only the latest ${LEAVE_LIMIT} are shown.`}</Cut>
                      ) : null}
                    </>
                  )}
                </Card>
              ) : null}
            </>
          }
          side={own}
        />
      </SaidArea>
    </div>
  );
}

/** Nobody answers their own request. */
const ANSWERS_WITHOUT_HR: Partial<Record<AppRole, string>> = {
  business_head: "the Founder",
  founder: "the Business Head",
};

export async function HrRequestsTab() {
  const me = await requireMe();
  const answers = keepsRecords(me.role);
  const [mine, others, on, otherHr, founder] = await Promise.all([
    loadHrRequests("mine"),
    answers ? loadHrRequests("others") : null,
    loadSwitches(),
    loadOtherHr(),
    isTop(me.role) ? null : loadFounderCanAnswer(),
  ]);
  const now = new Date();
  const ask = (
    <Card id="hr-ask" title="Ask HR">
      {!on.hr_requests ? (
        <p className="text-sm">{TAKEN_OVER}</p>
      ) : (
        <>
          {otherHr === false ? (
            <p className="text-sm">
              {`${me.role === "hr" ? "You are the only HR person here" : "There is no HR person here"}, so ${ANSWERS_WITHOUT_HR[me.role] ?? "the Business Head or the Founder"} answers.`}
            </p>
          ) : null}
          <AskHrForm
            founder={isTop(me.role) ? "no" : founder ? "yes" : "nobody"}
          />
        </>
      )}
    </Card>
  );
  const own = (
    <Card id="hr-mine" title="My requests">
      {mine === null ? (
        <Failed what="Your requests" />
      ) : (
        <HrRequestList
          rows={mine.rows}
          own
          canAnswer={false}
          now={now}
          empty="You have not asked HR anything here."
        />
      )}
    </Card>
  );
  return (
    <div className="flex flex-col gap-5">
      <SaidArea place="hr-requests">
        <Cols
          main={
            answers ? (
              <Card id="hr-others" title="Requests to HR">
                {others === null ? (
                  <Failed what="The requests to HR" />
                ) : (
                  <>
                    <HrRequestList
                      rows={others.rows}
                      own={false}
                      canAnswer={answers}
                      badges={me.role === "hr"}
                      now={now}
                      empty="No requests."
                    />
                    {others.cut ? (
                      <Cut>{`Only the first ${HR_LIMIT} open ones are shown.`}</Cut>
                    ) : null}
                  </>
                )}
              </Card>
            ) : (
              ask
            )
          }
          side={
            answers ? (
              <>
                {ask}
                {own}
              </>
            ) : (
              own
            )
          }
        />
      </SaidArea>
    </div>
  );
}

export async function PoliciesTab() {
  const me = await requireMe();
  const assigns = keepsRecords(me.role);
  const [mine, all, directory] = await Promise.all([
    loadPolicies("mine"),
    assigns ? loadPolicies("all") : null,
    assigns ? loadDirectory() : null,
  ]);
  const lines = all ? policySummaries(all.rows) : [];
  const own = (
    <Card id="policies-mine" title="My policies">
      {mine === null ? (
        <Failed what="Your policies" />
      ) : (
        <MyPolicies rows={mine.rows} />
      )}
    </Card>
  );
  if (!assigns) return own;
  return (
    <Cols
      main={
        <Card id="policies-all" title="Who has acknowledged">
          {all === null ? (
            <Failed what="The policies" />
          ) : (
            <>
              <PolicyProgress lines={lines} />
              {all.cut ? (
                <Cut>
                  Not every assignment was read, so these counts are incomplete.
                </Cut>
              ) : null}
            </>
          )}
        </Card>
      }
      side={
        <>
          {own}
          <Card id="policies-assign" title="Assign a policy">
            {directory === null ? (
              <Failed what="The people to choose from" />
            ) : (
              <AssignPolicyForm
                known={lines.map((l) => l.policy)}
                departments={directory.departments}
                people={directory.rows
                  .filter((p) => p.status !== "exited")
                  .map((p) => ({ id: p.id, name: p.name }))}
              />
            )}
          </Card>
        </>
      }
    />
  );
}
