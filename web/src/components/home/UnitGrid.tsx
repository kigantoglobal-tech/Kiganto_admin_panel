import Link from "next/link";
import {
  kpiHref,
  measuredText,
  NO_VALUE,
  stateOf,
  verdictOf,
} from "@/app/(app)/kpis/_lib/model";
import { KpiRemarkButton } from "@/components/threads/KpiRemarkButton";
import { keyId } from "@/components/threads/model";
import { ThreadBadge } from "@/components/threads/ThreadBadge";
import { BranchMark } from "@/components/layout/BranchMark";
import { requireMe } from "@/lib/auth/require-me";
import { type Branch, isBranch } from "@/lib/units";
import {
  type HomeKpi,
  type HomePlace,
  loadKpis,
  loadSection,
  type SectionAnswer,
  type TileNumbers,
} from "./data";
import { SEVERITIES } from "./model";
import { CountTile, NotLoaded, TileRow } from "./parts";
import type { HomeContext } from "./sections";
import { type TileId, tileHref, wordsOf } from "./tiles";
import { tileNote } from "./TileSection";

/**
 * The Founder and Business Head four-unit grid (docs/04 §2), the same card for
 * Kiganto Agency, Studio, AI and Tech, with the square of the menu: a few KPIs, the health of its client
 * brands, overdue work, open alerts by severity, pipeline and monthly fees.
 * Every number opens the list of exactly its records.
 *
 * A unit is not a remark record type (spec threads.record_type), so a unit
 * card's remarks sit on the Founder and Business Head's own page "reviews"
 * (threads.pages(), link "/"), anchored to the unit: unit:<code>.
 */

interface Wanted {
  scope: "unit" | "department";
  of: string;
  code: string;
}

/**
 * The few KPIs a card shows: delivery on time and work right the first time
 * for every unit, and one of the unit's own.
 * TODO(user question, 2026-12-26): which KPIs tell the Founder most.
 */
export const UNIT_KPIS: Readonly<Record<Branch, readonly Wanted[]>> = {
  agency: [
    { scope: "unit", of: "agency", code: "BH-01" },
    { scope: "unit", of: "agency", code: "FND-05" },
    { scope: "unit", of: "agency", code: "DMH-06" },
  ],
  studio: [
    { scope: "unit", of: "studio", code: "BH-01" },
    { scope: "unit", of: "studio", code: "FND-05" },
    { scope: "department", of: "studio", code: "STU-01" },
  ],
  ai_studio: [
    { scope: "unit", of: "ai_studio", code: "BH-01" },
    { scope: "unit", of: "ai_studio", code: "FND-05" },
    { scope: "department", of: "ai", code: "AI-04" },
  ],
  tech: [
    { scope: "unit", of: "tech", code: "BH-01" },
    { scope: "unit", of: "tech", code: "FND-05" },
    { scope: "department", of: "tech", code: "TEC-04" },
  ],
};

const TILES = [
  "unit-overdue",
  "unit-alerts",
  "unit-brands",
  "unit-pipeline",
  "unit-revenue",
] as const satisfies readonly TileId[];

const NONE: TileNumbers = { n: 0, amount: null, missing: 0, oldest: null };

/** What a unit has of a tile: of one key, or of every "unit:part" key added up. null: the tile was not answered. */
export function ofUnit(
  answer: SectionAnswer,
  tile: TileId,
  unit: string,
): TileNumbers | null {
  const keys = answer.tiles[tile]?.keys;
  if (!keys) return null;
  return Object.entries(keys)
    .filter(([key]) => key === unit || key.startsWith(`${unit}:`))
    .reduce((sum, [, v]) => ({ ...sum, n: sum.n + v.n }), {
      ...NONE,
      ...keys[unit],
      n: 0,
    });
}

const HEALTH = ["red", "amber", "not_reviewed", "green"] as const;

function KpiLine({ item, unit }: { item: HomeKpi; unit: HomePlace }) {
  const scope = { type: item.scope, id: item.scope_id };
  const state = item.kpi ? stateOf(item.kpi) : "not_measured";
  const verdict = item.kpi ? verdictOf(item.kpi) : null;
  const value =
    item.kpi && item.kpi.actual !== null
      ? measuredText(
          item.kpi.actual,
          item.kpi.unit,
          item.kpi.numerator,
          item.kpi.denominator,
        )
      : null;
  return (
    <li
      data-unit-kpi={`${unit.code}:${item.code}`}
      data-remark-anchor={keyId({
        recordType: "kpi",
        recordId: item.scope_id,
        pageKey: null,
        anchor: `kpi:${item.code}`,
      })}
      className="flex items-start justify-between gap-2 py-1.5"
    >
      <div className="flex min-w-0 flex-col">
        <Link
          href={kpiHref(item.code, scope)}
          className="text-link text-sm underline-offset-4 hover:underline"
        >
          {item.name}
        </Link>
        <span className="text-muted-foreground text-xs">
          {value === null
            ? NO_VALUE[state]
            : [
                state === "incomplete" || state === "failed"
                  ? NO_VALUE[state]
                  : null,
                verdict?.label,
                item.kpi?.running ? "still running" : null,
              ]
                .filter(Boolean)
                .join(", ")}
        </span>
      </div>
      <span className="flex items-center gap-1">
        {value === null ? null : (
          <span className="text-sm font-semibold tabular-nums">{value}</span>
        )}
        {item.scope_id ? (
          <KpiRemarkButton
            ownerId={item.scope_id}
            code={item.code}
            label={`${item.name} · ${unit.name}`}
            startPageKey="reviews"
          />
        ) : null}
      </span>
    </li>
  );
}

export async function UnitGrid({ ctx }: { ctx: HomeContext }) {
  await requireMe();
  const [answer, kpis] = await Promise.all([
    loadSection(TILES),
    loadKpis(Object.values(UNIT_KPIS).flat()),
  ]);
  // Answered, but not for this role: somebody else pointed at this layout.
  if (answer && !answer.units) return null;
  const outside = answer
    ? TILES.map((tile) => ({ tile, value: ofUnit(answer, tile, "other") }))
    : [];
  return (
    <section
      aria-labelledby="home-units"
      data-home-section="units"
      data-section=""
      className="flex flex-col gap-3"
    >
      <div className="flex flex-col gap-1">
        <h2 id="home-units" className="text-lg font-semibold">
          Business units
        </h2>
        <p className="text-muted-foreground text-sm">
          A brand or deal that needs two units is in both cards, so the cards do
          not add up to one total. Open a number to see what it counts.
        </p>
      </div>
      {!answer?.units ? (
        <NotLoaded what="The unit numbers" />
      ) : answer.units.length === 0 ? (
        <p className="text-muted-foreground text-sm">
          No business units are set up yet.
        </p>
      ) : (
        <>
          <ul
            aria-label="Business units"
            className="grid grid-cols-1 gap-3 md:grid-cols-2 2xl:grid-cols-4"
          >
            {answer.units.map((unit) => (
              <UnitCard
                key={unit.code}
                unit={unit}
                answer={answer}
                kpis={kpis}
                now={ctx.now}
              />
            ))}
          </ul>
          {outside.some(({ value }) => value && value.n > 0) ? (
            <div className="flex flex-col gap-1.5" data-outside-units="">
              <h3 className="text-sm font-medium">Outside the four units</h3>
              <p className="text-muted-foreground text-xs">
                Shared functions, and records that name no service or
                department.
              </p>
              <TileRow label="Outside the four units">
                {outside.map(({ tile, value }) =>
                  value && value.n > 0 ? (
                    <CountTile
                      key={tile}
                      label={wordsOf(tile).title.replace(" by unit", "")}
                      value={value.n}
                      href={tileHref(tile, "other")}
                      countKey={`${tile}:other`}
                      note={tileNote(tile, value, ctx.now)}
                    />
                  ) : null,
                )}
              </TileRow>
            </div>
          ) : null}
        </>
      )}
    </section>
  );
}

function UnitCard({
  unit,
  answer,
  kpis,
  now,
}: {
  unit: HomePlace;
  answer: SectionAnswer;
  kpis: HomeKpi[] | null;
  now: Date;
}) {
  const anchor = `unit:${unit.code}`;
  const of = (tile: TileId) => ofUnit(answer, tile, unit.code);
  const alerts = answer.tiles["unit-alerts"]?.keys;
  const brands = answer.tiles["unit-brands"]?.keys;
  const wanted = isBranch(unit.code) ? UNIT_KPIS[unit.code] : [];
  const own = (kpis ?? []).filter((item) =>
    wanted.some(
      (w) =>
        w.scope === item.scope &&
        w.of === item.scope_code &&
        w.code === item.code,
    ),
  );
  const money = (tile: "unit-pipeline" | "unit-revenue", label: string) => {
    const value = of(tile);
    return (
      <CountTile
        label={label}
        value={value?.n ?? null}
        href={tileHref(tile, unit.code)}
        countKey={`${tile}:${unit.code}`}
        note={value ? tileNote(tile, value, now) : null}
      />
    );
  };
  return (
    <li
      data-unit={unit.code}
      data-remark-anchor={keyId({
        recordType: "page",
        recordId: null,
        pageKey: "reviews",
        anchor,
      })}
      className="bg-card group/badge flex flex-col gap-3 rounded-xl border p-4"
    >
      <div className="flex items-start justify-between gap-2">
        {isBranch(unit.code) ? (
          <BranchMark branch={unit.code} className="mt-px" />
        ) : null}
        <div className="min-w-0 flex-1">
          <h3 className="text-base font-semibold wrap-anywhere">{unit.name}</h3>
          {unit.tagline ? (
            <p className="text-muted-foreground text-xs">{unit.tagline}</p>
          ) : null}
          <Link
            href={`/kpis?unit=${unit.id}`}
            aria-label={`Scorecard of ${unit.name}`}
            className="text-link text-xs underline underline-offset-4"
          >
            Scorecard
          </Link>
        </div>
        <ThreadBadge
          recordType="page"
          recordId={null}
          pageKey="reviews"
          anchor={anchor}
          label={unit.name}
          startPageKey="reviews"
          goTo="/"
          place="Business units · Home"
        />
      </div>
      {kpis === null ? (
        <NotLoaded what="The KPIs" />
      ) : (
        <ul aria-label={`KPIs of ${unit.name}`} className="divide-y">
          {own.map((item) => (
            <KpiLine key={item.code} item={item} unit={unit} />
          ))}
        </ul>
      )}
      <TileRow label={`${unit.name} work`}>
        <CountTile
          label="Overdue tasks"
          value={of("unit-overdue")?.n ?? null}
          href={tileHref("unit-overdue", unit.code)}
          countKey={`unit-overdue:${unit.code}`}
          tone="critical"
        />
        <CountTile
          label="Open alerts"
          value={of("unit-alerts")?.n ?? null}
          href={tileHref("unit-alerts", unit.code)}
          countKey={`unit-alerts:${unit.code}`}
          tone="attention"
          note={
            alerts
              ? SEVERITIES.map(
                  (s) => `${alerts[`${unit.code}:${s}`]?.n ?? 0} ${s}`,
                ).join(", ")
              : null
          }
        />
      </TileRow>
      <TileRow label={`${unit.name} clients`}>
        <CountTile
          label="Client brands"
          value={of("unit-brands")?.n ?? null}
          href={tileHref("unit-brands", unit.code)}
          countKey={`unit-brands:${unit.code}`}
          note={
            brands && (of("unit-brands")?.n ?? 0) > 0
              ? HEALTH.flatMap((h) => {
                  const n = brands[`${unit.code}:${h}`]?.n ?? 0;
                  return n > 0 ? [`${n} ${h.replace("_", " ")}`] : [];
                }).join(", ")
              : null
          }
        />
        {money("unit-pipeline", "Deals in the pipeline")}
        {money("unit-revenue", "Contract fees booked")}
      </TileRow>
    </li>
  );
}
