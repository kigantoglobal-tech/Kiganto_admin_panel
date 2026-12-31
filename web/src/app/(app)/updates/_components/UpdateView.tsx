import { keyId } from "@/components/threads/model";
import { ThreadBadge } from "@/components/threads/ThreadBadge";
import { formatDate, formatDateTime, MISSING_LABEL } from "@/lib/format";
import type { UpdateDetail } from "../_lib/data";
import { lineHours, lineName } from "../_lib/lines";
import type { DeptField } from "../_lib/schema";
import { updateLabel } from "./TeamBoard";

function Row({ label, value }: { label: string; value: string | null }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-muted-foreground text-xs font-medium">{label}</dt>
      <dd className="text-sm whitespace-pre-wrap">
        {value ?? <span className="text-muted-foreground">Not filled in</span>}
      </dd>
    </div>
  );
}

/**
 * One person's update, for the author, their line, the Founder and the
 * Business Head (daily_updates_public). Its remark badge opens the update's
 * own chat (G-15): talk about one person's update goes here, not on the page
 * remark (P1-T09 security R2-I1).
 */
export function UpdateView({
  update,
  deptFields = [],
  goTo,
}: {
  update: UpdateDetail;
  deptFields?: readonly DeptField[];
  goTo: string;
}) {
  const label = updateLabel(update.person_name, update.work_date);
  const status = update.submitted_at
    ? `${update.is_late ? "Submitted late" : "Submitted"} ${formatDateTime(update.submitted_at)}`
    : `Draft. ${MISSING_LABEL.update}.`;
  const extra = Object.entries(update.dept_fields ?? {});
  return (
    <section
      aria-labelledby={`update-${update.id}`}
      className="group/badge bg-card flex flex-col gap-4 rounded-xl border p-5"
      data-remark-anchor={keyId({
        recordType: "daily_update",
        recordId: update.id,
        pageKey: null,
        anchor: null,
      })}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 id={`update-${update.id}`} className="text-base font-semibold">
            {update.person_name} · {formatDate(update.work_date)}
          </h2>
          <p className="text-muted-foreground text-sm">{status}</p>
        </div>
        <ThreadBadge
          recordType="daily_update"
          recordId={update.id}
          label={label}
          startPageKey="updates"
          goTo={goTo}
          place="Daily update · Updates"
          className="opacity-100"
        />
      </div>
      <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Row label="Completed" value={update.completed} />
        <Row label="In progress" value={update.in_progress} />
        <Row label="Pending" value={update.pending} />
        <Row
          label="Blocker"
          value={update.no_blocker ? "No blocker" : update.blocker}
        />
        <Row label="Tomorrow" value={update.next_step} />
        {extra.map(([code, value]) => (
          <Row
            key={code}
            label={deptFields.find((f) => f.code === code)?.label ?? code}
            value={value === null || value === undefined ? null : String(value)}
          />
        ))}
        <Row
          label="Time per task or client"
          value={
            update.lines === null
              ? "Could not be loaded. Reload the page."
              : update.lines
                  .map((line) => `${lineName(line)}: ${lineHours(line)}`)
                  .join("\n") || null
          }
        />
      </dl>
      <p className="text-muted-foreground text-xs">
        To talk about this update, use its remark button. Only{" "}
        {update.person_name}, their managers, the Founder and the Business Head
        read those remarks.
      </p>
    </section>
  );
}
