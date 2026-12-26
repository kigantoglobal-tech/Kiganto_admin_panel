import type { Metadata } from "next";
import Link from "next/link";
import { ErrorState } from "@/components/data/ErrorState";
import { NoAccess } from "@/components/data/NoAccess";
import { StatusChip } from "@/components/data/StatusChip";
import { buttonVariants } from "@/components/ui/button";
import { requireMe } from "@/lib/auth/require-me";
import { formatDateTime } from "@/lib/format";
import { auditReadersText, readsAudit } from "../audit/_lib/access";
import { type Change, loadHistory } from "../audit/_lib/history";
import { keyWords, readsAdminConfig } from "../settings/_lib/settings";
import { RuleForm } from "./_components/RuleForm";
import { loadRules } from "./_lib/load";
import {
  type AlertRule,
  AREAS,
  changeText,
  limitText,
  paramLabel,
  previewSentence,
  ruleWords,
  runText,
} from "./_lib/rules";

export const metadata: Metadata = { title: "Alert rules · Kiganto OS" };

const CHANGES_SHOWN = 5;
const link = "text-link underline underline-offset-4";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/**
 * /admin/alert-rules (P4-T11, docs/03 §5, docs/04 §3): every rule of the alert
 * engine. ?rule=<code> opens one.
 */
export default async function AlertRulesPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const me = await requireMe();
  if (!readsAdminConfig(me.role))
    return (
      <div className="flex flex-col gap-6">
        <h1 className="text-2xl font-semibold">Alert rules</h1>
        <NoAccess
          actions={
            <Link href="/" className={buttonVariants({ variant: "outline" })}>
              Go to home
            </Link>
          }
        >
          Alert rules are for the Founder, the Business Head and the Portal
          Admin.
        </NoAccess>
      </div>
    );

  const [rules, history, params] = await Promise.all([
    loadRules(),
    loadHistory("alert_rules", "code"),
    searchParams,
  ]);
  const canReadLog = readsAudit(me.role);
  const now = new Date();
  const on = rules?.filter((rule) => rule.enabled && rule.runs).length ?? 0;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold">Alert rules</h1>
        <p className="text-muted-foreground max-w-3xl text-sm">
          What the panel watches by itself, from when on it says so, and who is
          told. Open a rule to see or change it. Times such as the daily update
          cut-off are under{" "}
          <Link href="/admin/settings" className={link}>
            Settings
          </Link>
          .
          {canReadLog
            ? ""
            : ` All changes are in the audit log, read by ${auditReadersText()}; here you see the last one.`}
        </p>
        {rules ? (
          <p className="text-sm">
            {on} of {rules.length} rules are on and running.
          </p>
        ) : null}
      </div>
      {rules === null ? (
        <ErrorState description="The alert rules could not be loaded. Nothing was changed. Try again in a moment." />
      ) : (
        AREAS.map((area) => {
          const own = rules.filter((rule) => ruleWords(rule).area === area);
          if (own.length === 0) return null;
          const id = `area-${area.toLowerCase().replaceAll(" ", "-")}`;
          return (
            <section
              key={area}
              aria-labelledby={id}
              className="flex flex-col gap-3"
            >
              <h2 id={id} className="text-lg font-semibold">
                {area}
              </h2>
              <ul className="flex flex-col gap-2">
                {own.map((rule) => (
                  <RuleRow
                    key={rule.code}
                    rule={rule}
                    open={params.rule === rule.code}
                    changes={history?.get(rule.code) ?? null}
                    canReadLog={canReadLog}
                    now={now}
                  />
                ))}
              </ul>
            </section>
          );
        })
      )}
    </div>
  );
}

const pill =
  "bg-card inline-flex h-5 shrink-0 items-center rounded-full border px-2 text-xs font-medium whitespace-nowrap";

function openText(rule: AlertRule): string {
  if (rule.open_count === null) return "Open alerts: not shown to you";
  if (!rule.runs) return "No alerts yet";
  return rule.open_count === 0 ? "None open" : `${rule.open_count} open`;
}

function RuleRow({
  rule,
  open,
  changes,
  canReadLog,
  now,
}: {
  rule: AlertRule;
  open: boolean;
  changes: Change[] | null;
  canReadLog: boolean;
  now: Date;
}) {
  const words = ruleWords(rule);
  return (
    <li
      id={rule.code}
      data-rule={rule.code}
      className="bg-card min-w-0 scroll-mt-20 rounded-xl border"
    >
      <details open={open}>
        <summary className="cursor-pointer p-4">
          <span className="inline-flex max-w-[calc(100%-1.5rem)] flex-wrap items-center gap-x-3 gap-y-1 align-top text-sm">
            <span className="font-semibold break-words">{rule.name}</span>
            <StatusChip enumName="severity" value={rule.severity} />
            <span
              className={`${pill} ${rule.enabled ? "text-status-ok border-status-ok/40" : "text-muted-foreground"}`}
            >
              {rule.enabled ? "On" : "Off"}
            </span>
            {rule.runs ? null : (
              <span
                className={`${pill} text-status-attention border-status-attention/40`}
              >
                Not running yet
              </span>
            )}
            <span className="text-muted-foreground">{openText(rule)}</span>
          </span>
        </summary>
        <div className="flex flex-col gap-4 border-t p-4 text-sm">
          <dl className="flex max-w-3xl flex-col gap-1">
            <Fact name="Watches">
              {words.watches}
              {words.note ? ` ${words.note}` : ""}
            </Fact>
            <Fact name="Runs">
              {rule.runs
                ? runText(rule.run_bucket)
                : "Not yet: the check behind it is not built or not connected, so it raises nothing. What is set here counts once it runs."}
            </Fact>
            {rule.runs ? (
              <Fact name="Closes">
                {rule.manual_resolve
                  ? "when a person closes it"
                  : "by itself, when the cause is gone"}
              </Fact>
            ) : null}
            {words.settings ? (
              <Fact name="Its times are under Settings">
                {words.settings.map((key, index) => (
                  <span key={key}>
                    {index > 0 ? ", " : ""}
                    <Link href={`/admin/settings#${key}`} className={link}>
                      {keyWords({ key, description: null }).label}
                    </Link>
                  </span>
                ))}
              </Fact>
            ) : null}
            <Fact name="Last change">
              {rule.changed_at
                ? `${formatDateTime(rule.changed_at, { now })}, by ${rule.changed_by ?? "a system job or a release"}`
                : "never changed since it was set up"}
            </Fact>
          </dl>
          {rule.can_edit ? (
            <RuleForm rule={rule} />
          ) : (
            <div className="flex flex-col gap-2">
              {Object.entries(rule.limits).map(([key, limit]) => (
                <p key={key}>
                  <span className="font-medium">
                    {paramLabel(rule.code, key)}:{" "}
                  </span>
                  {String(rule.params[key] ?? "not set")} ({limitText(limit)})
                </p>
              ))}
              <p className="bg-muted rounded-lg p-3" data-preview="">
                {rule.enabled
                  ? previewSentence(rule, rule.escalation_in_force)
                  : "Nobody is told: the rule is switched off."}
              </p>
              <p className="text-muted-foreground">
                The Founder and the Business Head change this rule.
              </p>
            </div>
          )}
          {canReadLog && changes ? (
            <div>
              <h3 className="font-medium">Earlier changes</h3>
              <ul className="mt-1 flex flex-col gap-1">
                {changes.slice(0, CHANGES_SHOWN).map((change) => (
                  <li key={change.id} className="break-words">
                    <span className="text-muted-foreground">
                      {formatDateTime(change.at, { now })},{" "}
                      {change.by ?? "a system job or a release"}:
                    </span>{" "}
                    {changeText(rule.code, change.before, change.after).join(
                      "; ",
                    )}
                  </li>
                ))}
              </ul>
              <p className="mt-1">
                <Link
                  href={`/admin/audit?table=alert_rules&record=${rule.code}`}
                  aria-label={`All changes of ${rule.name} in the audit log`}
                  className={link}
                >
                  All changes in the audit log
                </Link>
              </p>
            </div>
          ) : null}
        </div>
      </details>
    </li>
  );
}

function Fact({ name, children }: { name: string; children: React.ReactNode }) {
  return (
    <div className="break-words">
      <dt className="inline font-medium">{name}: </dt>
      <dd className="inline">{children}</dd>
    </div>
  );
}
