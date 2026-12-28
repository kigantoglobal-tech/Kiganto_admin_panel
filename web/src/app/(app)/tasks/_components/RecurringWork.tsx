import { Repeat } from "lucide-react";
import Link from "next/link";
import { EmptyState } from "@/components/data/EmptyState";
import { ErrorState } from "@/components/data/ErrorState";
import { Page, PageHead } from "@/components/data/Page";
import { buttonVariants } from "@/components/ui/button";
import { addDays, istToday } from "@/app/(app)/updates/_lib/dates";
import { requireMe } from "@/lib/auth/require-me";
import type { AppRole } from "@/lib/enums";
import { formatDate } from "@/lib/format";
import { brandText } from "../_lib/access";
import { recurrenceText } from "../_lib/recurrence";
import { tasksOf } from "../_lib/template-schema";
import {
  loadOfficeHours,
  loadRecurringWork,
  loadServiceOptions,
  loadTemplateBrands,
  type RecurringWorkData,
  TEMPLATE_LIMIT,
  type TemplateRow,
} from "../_lib/templates";
import { WorkBar } from "./BlockerHandoffNav";
import { NextDates, SwitchTemplate, TemplateForm } from "./TemplateForm";

const HERE = "/tasks?tab=templates";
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
        lede="Every night, the tasks of the next 7 days are created from this list. They go to the lead of the department, who can hand them on."
        actions={action}
      />
      <div className="flex min-w-0 flex-col gap-4">{children}</div>
    </Page>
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
  const lead = start.department_id ? work.leads[start.department_id] : null;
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
      {!row.active ? null : row.department === null ? (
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
  const [services, brands, hours] = await Promise.all([
    loadServiceOptions(),
    loadTemplateBrands(),
    loadOfficeHours(),
  ]);
  const title = open === "new" ? "Add recurring work" : "Change recurring work";
  return (
    <Page>
      <PageHead
        above={
          <Link href={HERE} className={LINK}>
            Back to recurring work
          </Link>
        }
        title={title}
        lede="Work that comes back every week or month. Its tasks are created 7 days ahead."
      />
      {open === "new" ? (
        <TemplateForm
          template={null}
          teams={work.teams}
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
