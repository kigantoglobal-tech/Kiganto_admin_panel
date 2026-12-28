import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { ErrorState } from "@/components/data/ErrorState";
import { KpiChip } from "@/components/data/KpiTile";
import { NoAccess } from "@/components/data/NoAccess";
import { FilterLink } from "@/app/(app)/tasks/_components/BlockerHandoffNav";
import { KpiRemarkButton } from "@/components/threads/KpiRemarkButton";
import { keyId } from "@/components/threads/model";
import { requireMe } from "@/lib/auth/require-me";
import { formatDate, formatDateTime } from "@/lib/format";
import {
  KpiBreakdown,
  KpiChanges,
  KpiInputs,
  KpiRecords,
} from "../../_components/KpiSections";
import { KpiTrend } from "../../_components/KpiTrend";
import {
  loadChanges,
  loadChoices,
  loadRecords,
  loadScorecard,
} from "../../_components/scorecard-data";
import {
  askedScope,
  CADENCE_WORD,
  countedText,
  earlierRole,
  formatKpiValue,
  isIncomplete,
  kpiHref,
  measuredText,
  NO_VALUE,
  one,
  openUntil,
  periodText,
  type Query,
  reasonOf,
  type Scope,
  scopeKey,
  scopeOfPath,
  scorecardHref,
  splitGroups,
  stateOf,
  targetText,
  trendText,
  verdictOf,
} from "../../_lib/model";

type Params = Promise<{ code: string; scorecard?: string[] }>;

export async function generateMetadata({
  params,
}: {
  params: Params;
}): Promise<Metadata> {
  await requireMe();
  const { code } = await params;
  return { title: `${decode(code).slice(0, 20)} · KPIs · Kiganto OS` };
}

/** A code from the address; a broken escape reads as no KPI. */
function decode(code: string): string {
  try {
    return decodeURIComponent(code);
  } catch {
    return code;
  }
}

/**
 * /kpis/<code>/<person | department | unit>/<id>, or /company (docs/02 F19
 * step 4): one KPI on one scorecard, named in the address. Without the second
 * part it is the viewer's own (older links; ?person= still works). A remark's
 * link comes here with ?thread=, which opens its window on top.
 */
export default async function KpiPage({
  params,
  searchParams,
}: {
  params: Params;
  searchParams: Promise<Query>;
}) {
  const me = await requireMe();
  const [{ code: rawCode, scorecard: parts }, query] = await Promise.all([
    params,
    searchParams,
  ]);
  const code = decode(rawCode);
  const asked = parts?.length ? scopeOfPath(parts) : askedScope(query);
  const scope: Scope | null =
    asked === "own" ? { type: "person", id: me.person.id } : asked;
  // The period is in the address too, so a tile of the last finished period leads to that one's number and records.
  const finished = one(query.period) === "finished";
  const card = scope ? await loadScorecard(scope, { code, finished }) : null;
  if (card === "error")
    return (
      <Page title="KPI">
        <ErrorState description="This KPI could not be loaded. Try again in a moment." />
      </Page>
    );
  const row = card?.tiles.find((t) => t.code === code);
  if (!scope || !card || !row)
    return (
      <NoAccess
        title="This KPI is not on a scorecard you can open"
        actions={
          <Link
            href="/kpis"
            className="text-link text-sm font-medium underline underline-offset-4"
          >
            Open your scorecard
          </Link>
        }
      />
    );

  const from = Math.max(0, Math.trunc(Number(one(query.records)) || 0));
  const [records, changes, choices] = await Promise.all([
    row.measurement_id ? loadRecords(row.measurement_id, from) : null,
    row.hidden ? [] : loadChanges(code, scope),
    loadChoices(),
  ]);
  const canSet = choices?.some(
    (c) => c.can_set && c.scope_type === scope.type && c.scope_id === scope.id,
  );
  const state = stateOf(row);
  const reason = reasonOf(row);
  const verdict = verdictOf(row);
  const label = `${row.name} · ${card.name}`;
  const split = splitGroups(row);
  const until = openUntil(row);
  const earlier = earlierRole(row);
  return (
    <Page
      title={label}
      above={
        <Link
          href={scorecardHref(scope, finished)}
          className="text-link w-fit text-sm underline-offset-4 hover:underline"
        >
          {scope.type === "person" && scope.id === me.person.id
            ? "Back to your scorecard"
            : `Back to ${card.name}'s scorecard`}
        </Link>
      }
    >
      <nav aria-label="Which period" className="flex flex-wrap gap-2">
        <FilterLink href={kpiHref(code, scope)} active={!finished}>
          Latest period
        </FilterLink>
        <FilterLink
          href={kpiHref(code, scope, { finished: true })}
          active={finished}
        >
          Last finished period
        </FilterLink>
      </nav>
      <section
        aria-label="The number"
        data-kpi-tile={row.code}
        data-remark-anchor={keyId({
          recordType: "kpi",
          recordId: scope.id,
          pageKey: null,
          anchor: `kpi:${row.code}`,
        })}
        className="bg-card relative flex flex-col gap-4 rounded-xl border p-4"
      >
        <div className="flex flex-wrap items-center gap-3 pr-12">
          <p
            className={
              row.actual === null
                ? "text-muted-foreground text-lg"
                : "text-3xl font-semibold tabular-nums"
            }
          >
            {row.actual === null
              ? NO_VALUE[state]
              : measuredText(
                  row.actual,
                  row.unit,
                  row.numerator,
                  row.denominator,
                )}
          </p>
          {row.actual !== null && state === "failed" ? (
            <KpiChip label={NO_VALUE.failed} tone="attention" />
          ) : null}
          {isIncomplete(row) && (row.actual !== null || state === "split") ? (
            <KpiChip label={NO_VALUE.incomplete} tone="attention" />
          ) : null}
          {verdict ? <KpiChip {...verdict} /> : null}
          {row.running ? <KpiChip label="Still running" tone="info" /> : null}
        </div>
        {scope.id && !row.hidden ? (
          <KpiRemarkButton
            ownerId={scope.id}
            code={row.code}
            label={label}
            startPageKey="performance"
            className="absolute top-3 right-3"
          />
        ) : null}
        {earlier ? <p className="text-sm">{earlier}</p> : null}
        {split.length > 0 ? (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {split.map((group) => (
              <div key={group.key} className="rounded-lg border p-3 text-sm">
                <h2 className="font-semibold">{group.label}</h2>
                <dl className="mt-1 flex flex-col gap-1">
                  {group.parts.map((part) => (
                    <div
                      key={part.label}
                      className="flex justify-between gap-3"
                    >
                      <dt className="text-muted-foreground">{part.label}</dt>
                      <dd className="font-semibold tabular-nums">
                        {part.value}
                      </dd>
                    </div>
                  ))}
                </dl>
              </div>
            ))}
          </div>
        ) : null}
        {reason ? <p className="text-sm">{reason}</p> : null}
        {until ? (
          <p className="text-sm">
            Can still change until {formatDate(until)}: it follows what began in
            this period to the end of the next one.
          </p>
        ) : null}
        {row.hidden ? null : (
          <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <Fact label={CADENCE_WORD[row.cadence]}>
              {row.period_start && row.period_end
                ? periodText(row.period_start, row.period_end)
                : "Not measured yet"}
            </Fact>
            <Fact label="Target">
              {state === "split"
                ? "Not compared with a target"
                : targetText(row)}
              {state !== "split" && row.target !== null && row.target_from
                ? `, from ${formatDate(row.target_from)}${row.target_scope === "role" ? ", set for the role" : ""}`
                : ""}
            </Fact>
            <Fact label="Baseline">
              {row.baseline === null
                ? "Not set"
                : formatKpiValue(row.baseline, row.unit)}
            </Fact>
            <Fact label="Weight">{row.weight ?? "No weight"}</Fact>
            <Fact label="Against the period before">
              {trendText(row) ?? "Nothing to compare"}
            </Fact>
            <Fact label="Calculated">
              {formatDateTime(row.computed_at, { missing: "Not yet" })}
            </Fact>
          </dl>
        )}
        {canSet && !row.hidden ? (
          <p className="text-sm">
            <Link
              href={`/kpis?tab=targets&for=${encodeURIComponent(scopeKey(scope))}`}
              className="text-link underline underline-offset-4"
            >
              Set the target
            </Link>
          </p>
        ) : null}
      </section>

      <Section id="kpi-how" title="How it is measured">
        <p className="max-w-2xl text-sm">{row.formula}</p>
        {row.counted ? (
          <p className="text-muted-foreground max-w-2xl text-sm">
            What the number is: {countedText(row.counted)}
          </p>
        ) : null}
        {row.evidence ? (
          <p className="text-muted-foreground max-w-2xl text-sm">
            Evidence source: {row.evidence}
            {row.cadence_text ? `. Review: ${row.cadence_text}` : ""}
          </p>
        ) : null}
        <p className="text-muted-foreground text-sm">
          {row.direction === "down" ? "Lower is better." : "Higher is better."}
        </p>
        <KpiInputs code={row.code} name={row.name} />
      </Section>

      {row.hidden ? null : (
        <>
          {state === "split" ? null : <KpiBreakdown row={row} />}
          <Section id="kpi-trend" title="The last periods">
            {row.past.length === 0 ? (
              <p className="text-muted-foreground text-sm">
                Nothing was measured yet.
              </p>
            ) : (
              <KpiTrend name={row.name} unit={row.unit} past={row.past} />
            )}
          </Section>
          {row.measurement_id ? (
            <Section id="kpi-records" title="Records counted">
              <KpiRecords
                page={records}
                row={row}
                scope={scope}
                finished={finished}
              />
            </Section>
          ) : null}
          <Section id="kpi-changes" title="Who set what">
            <KpiChanges changes={changes} unit={row.unit} />
          </Section>
        </>
      )}
    </Page>
  );
}

function Page({
  title,
  above,
  children,
}: {
  title: string;
  above?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        {above}
        <h1 className="text-2xl font-semibold">{title}</h1>
      </div>
      {children}
    </div>
  );
}

function Section({
  id,
  title,
  children,
}: {
  id: string;
  title: string;
  children: ReactNode;
}) {
  return (
    <section aria-labelledby={id} className="flex flex-col gap-3">
      <h2 id={id} className="text-lg font-semibold">
        {title}
      </h2>
      {children}
    </section>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-muted-foreground text-xs">{label}</dt>
      <dd className="text-sm">{children}</dd>
    </div>
  );
}
