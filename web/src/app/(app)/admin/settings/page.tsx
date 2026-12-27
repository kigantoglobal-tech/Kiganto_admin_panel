import type { Metadata } from "next";
import Link from "next/link";
import { ErrorState } from "@/components/data/ErrorState";
import { NoAccess } from "@/components/data/NoAccess";
import { buttonVariants } from "@/components/ui/button";
import { requireMe } from "@/lib/auth/require-me";
import { formatDate, formatDateTime } from "@/lib/format";
import { auditReadersText, readsAudit } from "../audit/_lib/access";
import { type Change, loadHistory } from "../audit/_lib/history";
import { SettingForm } from "./_components/SettingForm";
import { type Holiday, loadHolidays, loadSettings } from "./_lib/load";
import {
  type Json,
  keyWords,
  readsAdminConfig,
  type Setting,
  SUBJECTS,
  valueText,
} from "./_lib/settings";

export const metadata: Metadata = { title: "Settings · Kiganto OS" };

const link = "text-link underline underline-offset-4";

/**
 * /admin/settings (P4-T11, docs/04 §3, docs/05 settings): every key the
 * database has, by subject. Who may change which, and what a value may be, is
 * the database's answer (settings_overview, can_edit_setting, values_check).
 */
export default async function SettingsPage() {
  const me = await requireMe();
  if (!readsAdminConfig(me.role))
    return (
      <div className="flex flex-col gap-6">
        <h1 className="text-2xl font-semibold">Settings</h1>
        <NoAccess
          actions={
            <Link href="/" className={buttonVariants({ variant: "outline" })}>
              Go to home
            </Link>
          }
        >
          The company settings are for the Founder, the Business Head and the
          Portal Admin. Your own settings are under your name, at the top.
        </NoAccess>
      </div>
    );

  const [settings, holidays, history] = await Promise.all([
    loadSettings(),
    loadHolidays(new Date()),
    loadHistory("settings"),
  ]);
  const canReadLog = readsAudit(me.role);
  const now = new Date();

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold">Settings</h1>
        <p className="text-muted-foreground max-w-3xl text-sm">
          The times, limits and choices the whole panel works with. A change
          counts from the moment it is saved, and is written to the audit log.
          {canReadLog
            ? ""
            : ` The log is read by ${auditReadersText()}; here you see the last change.`}{" "}
          When an alert is raised is set under{" "}
          <Link href="/admin/alert-rules" className={link}>
            Alert rules
          </Link>
          .
        </p>
      </div>
      {settings === null ? (
        <ErrorState description="The settings could not be loaded. Nothing was changed. Try again in a moment." />
      ) : (
        SUBJECTS.map((subject) => {
          const own = settings.filter(
            (row) => keyWords(row).subject === subject,
          );
          if (own.length === 0) return null;
          const id = `subject-${subject.toLowerCase().replaceAll(" ", "-")}`;
          return (
            <section
              key={subject}
              aria-labelledby={id}
              className="flex flex-col gap-3"
            >
              <h2 id={id} className="text-lg font-semibold">
                {subject}
              </h2>
              <ul className="flex flex-col gap-3">
                {own.map((row) => (
                  <SettingCard
                    key={row.key}
                    row={row}
                    changes={history?.get(row.key) ?? null}
                    canReadLog={canReadLog}
                    now={now}
                  />
                ))}
                {subject === "Working time" ? (
                  <Holidays days={holidays} now={now} />
                ) : null}
              </ul>
            </section>
          );
        })
      )}
    </div>
  );
}

const card = "bg-card flex min-w-0 flex-col gap-3 rounded-xl border p-4";

function SettingCard({
  row,
  changes,
  canReadLog,
  now,
}: {
  row: Setting;
  changes: Change[] | null;
  canReadLog: boolean;
  now: Date;
}) {
  const words = keyWords(row);
  return (
    <li id={row.key} data-setting={row.key} className={`${card} scroll-mt-20`}>
      <div className="flex flex-col gap-1">
        <h3 className="font-semibold break-words">{words.label}</h3>
        <p className="max-w-3xl text-sm break-words">{words.meaning}</p>
      </div>
      {words.fixed ? (
        <p className="max-w-3xl text-sm break-words" data-fixed="">
          <span className="font-medium">Fixed: </span>
          {words.fixed}
        </p>
      ) : row.can_edit ? (
        <SettingForm
          settingKey={row.key}
          label={words.label}
          rule={row.rule}
          value={row.value}
        />
      ) : (
        <p className="text-sm break-words" data-value="">
          <span className="font-medium">Now: </span>
          {valueText(row.rule, row.value)}
        </p>
      )}
      <dl className="text-muted-foreground flex max-w-3xl flex-col gap-1 text-sm">
        {words.affects ? (
          <div>
            <dt className="text-foreground inline font-medium">Affects: </dt>
            <dd className="inline">{words.affects}</dd>
          </div>
        ) : null}
        {row.in_use || words.fixed ? null : (
          <div>
            <dt className="text-foreground inline font-medium">
              Not used yet:{" "}
            </dt>
            <dd className="inline">
              the database does not read this key so far, so a change has no
              effect there today.
            </dd>
          </div>
        )}
        {row.known ? null : (
          <div>
            <dt className="text-foreground inline font-medium">Key: </dt>
            <dd className="inline font-mono break-all">{row.key}</dd>
          </div>
        )}
        <div>
          <dt className="text-foreground inline font-medium">Last change: </dt>
          <dd className="inline">
            {row.changed_at
              ? `${formatDateTime(row.changed_at, { now })}, by ${row.changed_by ?? "a system job or a release"}`
              : "never changed since it was set up"}
          </dd>
        </div>
        {row.can_edit || words.fixed ? null : (
          <div>
            <dt className="text-foreground inline font-medium">
              Who changes it:{" "}
            </dt>
            <dd className="inline">the Founder and the Business Head</dd>
          </div>
        )}
      </dl>
      {canReadLog && row.changed_at ? (
        <History
          row={row}
          changes={changes ?? []}
          label={words.label}
          now={now}
        />
      ) : null}
    </li>
  );
}

function History({
  row,
  changes,
  label,
  now,
}: {
  row: Setting;
  changes: Change[];
  label: string;
  now: Date;
}) {
  return (
    <details className="text-sm">
      <summary className="cursor-pointer font-medium">
        <span className="sr-only">{label}: </span>
        Earlier changes
      </summary>
      <ul className="mt-2 flex flex-col gap-2">
        {changes.map((change) => (
          <li key={change.id} className="break-words">
            <span className="text-muted-foreground">
              {formatDateTime(change.at, { now })},{" "}
              {change.by ?? "a system job or a release"}:
            </span>{" "}
            {valueText(row.rule, change.before.value as Json)}
            <span aria-hidden="true"> → </span>
            <span className="sr-only"> became </span>
            {valueText(row.rule, change.after.value as Json)}
          </li>
        ))}
      </ul>
      <p className="mt-2">
        <Link
          href={`/admin/audit?table=settings&record=${row.key}`}
          aria-label={`All changes in the audit log: ${label}`}
          className={link}
        >
          All changes in the audit log
        </Link>
      </p>
    </details>
  );
}

function Holidays({ days, now }: { days: Holiday[] | null; now: Date }) {
  return (
    <li className={card} data-setting="holidays">
      <div className="flex flex-col gap-1">
        <h3 className="font-semibold">Holidays and working days</h3>
        <p className="max-w-3xl text-sm">
          Due times skip these days. HR keeps the list. Each person&apos;s
          working days are set on their profile; Monday to Saturday is the
          standard.
        </p>
      </div>
      {days === null ? (
        <p role="status" className="text-status-attention text-sm">
          The holidays could not be loaded.
        </p>
      ) : days.length === 0 ? (
        <p className="text-sm">
          No holiday from today on is recorded. Until HR adds the list, due
          times count holidays as working days.
        </p>
      ) : (
        <ul
          className="flex flex-wrap gap-x-6 gap-y-1 text-sm"
          aria-label="Holidays from today on"
        >
          {days.map((day) => (
            <li key={day.day} className="break-words">
              {formatDate(day.day, { now })}: {day.name}
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}
