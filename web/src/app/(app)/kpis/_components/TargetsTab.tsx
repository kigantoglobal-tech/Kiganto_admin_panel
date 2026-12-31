import { EmptyState } from "@/components/data/EmptyState";
import { ErrorState } from "@/components/data/ErrorState";
import { KpiChip } from "@/components/data/KpiTile";
import { Button } from "@/components/ui/button";
import { INPUT } from "@/app/(app)/tasks/_components/fieldStyle";
import { requireMe } from "@/lib/auth/require-me";
import { formatDate } from "@/lib/format";
import {
  CADENCE_WORD,
  formatKpiValue,
  type ScorecardChoice,
  targetText,
  weightText,
  weightTotal,
} from "../_lib/model";
import { CountingButton, TargetForm, WeightsForm } from "./KpiForms";
import {
  type ListChoice,
  loadTargets,
  type StoredTarget,
  targetChoices,
  type TargetsRow,
  typedValue,
} from "./targets-data";

const GROUPS: readonly ListChoice["group"][] = [
  "Roles",
  "Department scorecards",
  "Company and units",
  "Departments",
  "People",
];

/**
 * Targets and weights (docs/02 F19 step 2, docs/04 §3): the Founder and the
 * Business Head for every role, unit, department and person; a Team Lead for
 * their people and their department.
 */
export async function TargetsTab({
  choices,
  asked,
}: {
  choices: readonly ScorecardChoice[];
  asked: string | null;
}) {
  const me = await requireMe();
  const top = me.role === "founder" || me.role === "business_head";
  const lists = await targetChoices(choices, top);
  if (!lists)
    return (
      <ErrorState description="The targets could not be loaded. Try again in a moment." />
    );
  const choice = lists.find((l) => l.key === asked) ?? lists[0];
  if (!choice)
    return (
      <EmptyState title="Nothing to set">
        You set targets for the people who report to you and for the department
        you lead. There are none yet.
      </EmptyState>
    );
  const list = await loadTargets(choice);
  return (
    <div className="flex flex-col gap-6">
      <form
        action="/kpis"
        aria-label="Whose targets"
        className="flex flex-wrap items-end gap-2"
      >
        <input type="hidden" name="tab" value="targets" />
        <div className="flex min-w-0 flex-col gap-1">
          <label htmlFor="targets-for" className="text-sm font-medium">
            Targets for
          </label>
          <select
            key={choice.key}
            id="targets-for"
            name="for"
            defaultValue={choice.key}
            className={`${INPUT} max-w-full`}
          >
            {GROUPS.map((group) => {
              const options = lists.filter((l) => l.group === group);
              return options.length === 0 ? null : (
                <optgroup key={group} label={group}>
                  {options.map((l) => (
                    <option key={l.key} value={l.key}>
                      {l.label}
                    </option>
                  ))}
                </optgroup>
              );
            })}
          </select>
        </div>
        <Button type="submit" variant="outline">
          Show
        </Button>
      </form>
      {!list ? (
        <ErrorState description="These targets could not be loaded. Try again in a moment." />
      ) : list.rows.length === 0 ? (
        <EmptyState title="No KPIs here yet">
          A KPI shows here once it is measured for {list.label}.
        </EmptyState>
      ) : (
        <>
          <section
            aria-labelledby="targets-heading"
            className="flex flex-col gap-3"
          >
            <h2 id="targets-heading" className="text-lg font-semibold">
              Targets of {list.label}
            </h2>
            <p className="text-muted-foreground max-w-2xl text-sm">
              {list.weights
                ? "A target here holds for everyone in this role who has none of their own. A KPI counts once it has a weight, a target and a baseline; until then it is tracking only."
                : "A target here holds for this scorecard only and goes before the target of the role."}{" "}
              Every period keeps the target it had when it ended.
            </p>
            <ul className="flex flex-col gap-3">
              {list.rows.map((row) => (
                <TargetRow
                  key={`${list.key}:${row.code}`}
                  row={row}
                  scope={list.scope}
                  counting={list.weights !== null}
                />
              ))}
            </ul>
          </section>
          {list.weights ? (
            <section
              aria-labelledby="weights-heading"
              className="flex flex-col gap-3"
            >
              <h2 id="weights-heading" className="text-lg font-semibold">
                Weights
              </h2>
              <p className="text-muted-foreground max-w-2xl text-sm">
                How much each KPI matters on this scorecard. They add up to 100,
                or all are empty. New weights hold from today; finished periods
                keep the old ones.
              </p>
              <ShortWeights rows={list.rows} />
              <WeightsForm
                key={list.key}
                role={list.weights.role}
                department={list.weights.department}
                label={list.label}
                rows={list.rows}
              />
            </section>
          ) : null}
        </>
      )}
    </div>
  );
}

/** Weights that were set for a KPI that is on no scorecard any more leave the others short of 100. */
export function ShortWeights({
  rows,
}: {
  rows: readonly Pick<TargetsRow, "weight">[];
}) {
  const { hundredths, any } = weightTotal(
    rows.map((row) => (row.weight === null ? null : String(row.weight))),
  );
  if (!any || hundredths === 10_000) return null;
  return (
    <p
      role="note"
      data-weights-short=""
      className="border-status-attention max-w-2xl border-l-[3px] pl-3 text-sm"
    >
      These weights add up to {weightText(hundredths)}, not 100: a KPI that had
      the rest is not on this scorecard any more. Set them again, so that they
      add up to 100.
    </p>
  );
}

function setLine(row: TargetsRow, t: StoredTarget): string {
  const base =
    t.baseline === null
      ? "no baseline"
      : `baseline ${formatKpiValue(t.baseline, row.unit)}`;
  return `${targetText({ ...row, target: t.target })}, ${base}, from ${formatDate(t.from)}`;
}

function TargetRow({
  row,
  scope,
  counting,
}: {
  row: TargetsRow;
  scope: string;
  counting: boolean;
}) {
  const newest = row.next ?? row.current;
  return (
    <li
      data-target-row={row.code}
      className="bg-card flex flex-col gap-2 rounded-xl border p-4 text-sm"
    >
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="font-semibold">
          <span className="text-muted-foreground font-normal">{row.code}</span>{" "}
          {row.name}
        </h3>
        <KpiChip
          label={row.active ? "Counts" : "Tracking only"}
          tone={row.active ? "info" : "neutral"}
        />
        <span className="text-muted-foreground text-xs">
          Every {CADENCE_WORD[row.cadence].toLowerCase()} ·{" "}
          {row.weight === null ? "no weight" : `weight ${row.weight}`}
        </span>
      </div>
      <p>
        {row.current
          ? setLine(row, row.current)
          : row.inherited !== null
            ? `No target of its own. The role's holds: ${formatKpiValue(row.inherited, row.unit)}.`
            : "No target yet."}
      </p>
      {row.next ? <p>Next: {setLine(row, row.next)}</p> : null}
      {counting ? (
        <CountingButton
          key={String(row.active)}
          code={row.code}
          name={row.name}
          counts={row.active}
        />
      ) : null}
      <details>
        <summary
          aria-label={`Set a target for ${row.name}`}
          className="text-link w-fit cursor-pointer"
        >
          Set a target
        </summary>
        <div className="mt-3">
          <TargetForm
            code={row.code}
            name={row.name}
            unit={row.unit}
            scope={scope}
            earliest={row.earliest}
            lastMeasured={row.lastMeasured}
            start={{
              target: typedValue(newest?.target ?? null, row.unit),
              baseline: typedValue(newest?.baseline ?? null, row.unit),
              from:
                newest && newest.from >= row.earliest
                  ? newest.from
                  : row.earliest,
              version: row.version,
            }}
          />
        </div>
      </details>
    </li>
  );
}
