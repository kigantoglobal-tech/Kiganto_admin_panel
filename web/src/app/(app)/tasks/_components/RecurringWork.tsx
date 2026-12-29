import { BackLink } from "@/components/layout/BackLink";
import { Repeat } from "lucide-react";
import Link from "next/link";
import { EmptyState } from "@/components/data/EmptyState";
import { ErrorState } from "@/components/data/ErrorState";
import { Page, PageHead } from "@/components/data/Page";
import { buttonVariants } from "@/components/ui/button";
import { addDays, istToday } from "@/app/(app)/updates/_lib/dates";
import { requireMe } from "@/lib/auth/require-me";
import { type AppRole, roleLabel } from "@/lib/enums";
import { formatDate } from "@/lib/format";
import { brandText } from "../_lib/access";
import { namesText, recurrenceText } from "../_lib/recurrence";
import { tasksOf } from "../_lib/template-schema";
import {
  loadOfficeHours,
  loadRecurringWork,
  loadServiceOptions,
  loadTemplateBrands,
  loadTemplatePeople,
  MON_TO_SAT,
  type Receives,
  type RecurringWorkData,
  TEMPLATE_LIMIT,
  type TemplateRow,
} from "../_lib/templates";
import { WorkBar } from "./BlockerHandoffNav";
import { NextDates, SwitchTemplate, TemplateForm } from "./TemplateForm";

const HERE = "/tasks?tab=templates";
/** The same file as templates/starter/task_templates.csv (scripts/starter-list.test.mjs). */
const STARTER = "/starter/task_templates.csv";
const LINK = "text-link w-fit text-sm underline-offset-4 hover:underline";

/**
 * /tasks?tab=templates (docs/02 F8, the Team Lead's Get started step): the
 * recurring work of the person's department. Its Team Lead and the Business
 * Head add (&open=new), change (&open=<id>), switch off and on; everybody else
 * of the department reads.
 */
export async function RecurringWork({
  open,
  added,
}: {
  open?: string;
  added?: string;
}) {
  const me = await requireMe();
  const work = await loadRecurringWork();
  if (work === null)
    return (
      <List role={me.role}>
        <ErrorState description="The recurring work could not be loaded. Try again in a moment." />
      </List>
    );
  const mayAdd = work.teams.length > 0;
  const fresh = added ? work.rows.find((row) => row.start.id === added) : null;
  if (open && (mayAdd || work.rows.some((row) => row.writes)))
    return <OneTemplate work={work} open={open} />;
  return (
    <List
      role={me.role}
      action={
        mayAdd ? (
          <Link href={`${HERE}&open=new`} className={buttonVariants()}>
            Add recurring work
          </Link>
        ) : null
      }
    >
      {mayAdd ? null : (
        <p className="text-muted-foreground text-sm">
          The Team Lead of the department, the Business Head and the Founder set
          this up.
        </p>
      )}
      {fresh ? (
        <p role="status" className="text-status-ok text-sm">
          Added.{" "}
          {fresh.stop?.reason
            ? "Nothing is created from it yet. Below it says why."
            : (fresh.start.starts_on ?? "") > addDays(istToday(), 8)
              ? "Its first tasks are created 7 days before they are needed."
              : "Its first tasks are created tonight, for the next 7 days."}
        </p>
      ) : null}
      {work.company ? (
        <p className="text-muted-foreground text-sm">
          A list with the regular work of every role is ready:{" "}
          <a
            href={STARTER}
            download="task_templates.csv"
            className="text-link underline underline-offset-4"
          >
            download the starter list
          </a>
          , change what does not fit, and load it under{" "}
          <Link
            href="/admin/imports"
            className="text-link underline underline-offset-4"
          >
            Imports
          </Link>{" "}
          as task_templates.csv. Change what is loaded already here, not in the
          file: a changed row comes in as a second list.
        </p>
      ) : null}
      {work.rows.length === 0 ? (
        <EmptyState title="No recurring work yet" icon={Repeat}>
          Work that comes back every week or month, such as a report, shows here
          once it is set up for your department.
        </EmptyState>
      ) : (
        <ul className="flex flex-col gap-3" aria-label="Recurring work">
          {work.rows.map((row) => (
            <Template key={row.start.id} row={row} work={work} />
          ))}
        </ul>
      )}
      {work.cut ? (
        <p role="status" className="text-muted-foreground text-sm">
          Only the first {TEMPLATE_LIMIT} are shown.
        </p>
      ) : null}
    </List>
  );
}

function List({
  role,
  action,
  children,
}: {
  role: AppRole;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <Page>
      <PageHead
        above={<WorkBar role={role} current="/tasks?tab=templates" />}
        title="Recurring work"
        lede="Every night, the tasks of the next 7 days are created from this list, for the people named on each. Somebody checks every task."
        actions={action}
      />
      <div className="flex min-w-0 flex-col gap-4">{children}</div>
    </Page>
  );
}

/** "For everybody with the role Finance": who it is for, as it was chosen. Null: the lead, named below. */
function forWhom({ start, people }: TemplateRow): string | null {
  switch (start.gives_to) {
    case "lead":
      return null;
    case "person":
      return people[0] ? `For ${people[0].name}` : "For one person";
    case "role":
      return `For everybody with the role ${roleLabel(start.for_role as AppRole)}`;
    case "brand_managers":
      return "For the Account Manager of each client";
  }
}

/** Who gets it tonight and who checks it, one line for each who checks. */
function Receivers({ people }: { people: readonly Receives[] }) {
  const byChecker = new Map<string | null, string[]>();
  for (const { name, checker, brands } of people)
    byChecker.set(checker, [
      ...(byChecker.get(checker) ?? []),
      brands
        ? `${name} (${brands} ${brands === 1 ? "client" : "clients"})`
        : name,
    ]);
  return (
    <ul className="flex flex-col gap-1">
      {[...byChecker].map(([checker, names]) => (
        <li key={checker ?? ""}>
          Goes to {namesText(names)}.{" "}
          {checker
            ? `${checker} checks it.`
            : "Nobody is above to check it, so they approve it themselves."}
        </li>
      ))}
    </ul>
  );
}

function Template({
  row,
  work,
}: {
  row: TemplateRow;
  work: RecurringWorkData;
}) {
  const { start } = row;
  const tasks = tasksOf(start.items);
  const lead =
    start.gives_to === "lead"
      ? start.department_id
        ? work.leads[start.department_id]
        : null
      : {
          name: row.people.length === 1 ? row.people[0].name : "each of them",
          // A client who stops it says so itself.
          problem:
            row.people.length > 0
              ? null
              : start.gives_to === "person"
                ? "this person has left, is not in the department any more, or has no working days"
                : start.gives_to === "role"
                  ? "nobody has this role there now"
                  : "no active client has an Account Manager",
          weekdays: MON_TO_SAT,
        };
  return (
    <li
      data-template={start.id}
      className="bg-card flex flex-col gap-2 rounded-xl border p-4 text-sm"
    >
      <h2 className="font-medium">{start.name}</h2>
      <p className="text-muted-foreground">
        {row.active ? "" : "Switched off · "}
        {recurrenceText(start.recurrence)}
        {" · "}
        {row.department ?? "The whole company"}
        {forWhom(row) ? ` · ${forWhom(row)}` : ""}
        {start.brand_id ? ` · ${brandText(start.brand_id, row.brand)}` : ""}
        {start.starts_on && start.starts_on > istToday()
          ? ` · From ${formatDate(start.starts_on)}`
          : ""}
      </p>
      {start.instructions ? (
        <p className="line-clamp-4 break-words whitespace-pre-line">
          {start.instructions}
        </p>
      ) : null}
      {tasks.length > 0 ? (
        <ol className="list-decimal pl-5">
          {tasks.map((task) => (
            <li key={task.from}>{task.title}</li>
          ))}
        </ol>
      ) : (
        <p>No tasks in it, so it creates nothing.</p>
      )}
      {row.active && !lead?.problem && !row.stop?.reason ? (
        <Receivers people={row.people} />
      ) : null}
      {!row.active ? null : lead === null ? (
        <p>
          It belongs to no department, so it creates nothing. Choose one to
          start it.
        </p>
      ) : lead ? (
        <NextDates
          rule={start.recurrence}
          offset={Number(tasks[0]?.offset ?? 0)}
          time={start.due_time}
          startsOn={start.starts_on}
          stop={row.stop}
          lead={lead}
          holidays={work.holidays}
          today={istToday()}
        />
      ) : null}
      {row.writes ? (
        <div className="flex flex-wrap items-start gap-2">
          <Link
            href={`${HERE}&open=${start.id}`}
            aria-label={`Change ${start.name}`}
            className={buttonVariants({ variant: "outline", size: "sm" })}
          >
            Change
          </Link>
          <SwitchTemplate id={start.id} name={start.name} active={row.active} />
        </div>
      ) : null}
    </li>
  );
}

async function OneTemplate({
  work,
  open,
}: {
  work: RecurringWorkData;
  open: string;
}) {
  await requireMe();
  const row = work.rows.find((r) => r.start.id === open) ?? null;
  const [services, brands, hours, people] = await Promise.all([
    loadServiceOptions(),
    loadTemplateBrands(),
    loadOfficeHours(),
    loadTemplatePeople(),
  ]);
  const title = open === "new" ? "Add recurring work" : "Change recurring work";
  return (
    <Page>
      <PageHead
        above={
          <BackLink href={HERE} className={LINK}>
            Back to recurring work
          </BackLink>
        }
        title={title}
        lede="Work that comes back every week or month. Its tasks are created 7 days ahead."
      />
      {open === "new" ? (
        <TemplateForm
          template={null}
          teams={work.teams}
          company={work.company}
          people={people}
          services={services}
          brands={brands}
          hours={hours}
          stop={null}
          leads={work.leads}
          holidays={work.holidays}
          today={istToday()}
        />
      ) : row?.writes ? (
        <TemplateForm
          template={row.start}
          teams={
            // The stored department stays a choice, also when it is closed now.
            row.start.department_id === null ||
            work.teams.some((t) => t.id === row.start.department_id)
              ? work.teams
              : [
                  ...work.teams,
                  {
                    id: row.start.department_id,
                    label: row.department ?? "The department it has now",
                  },
                ]
          }
          company={work.company}
          people={people}
          services={services}
          brands={brands}
          hours={hours}
          stop={row.stop}
          leads={work.leads}
          holidays={work.holidays}
          today={istToday()}
        />
      ) : (
        <p className="text-sm" role="status">
          This is not there any more, or it is not yours to change.
        </p>
      )}
    </Page>
  );
}
