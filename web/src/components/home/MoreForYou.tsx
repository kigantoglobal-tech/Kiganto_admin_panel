import Link from "next/link";
import type { ReactNode } from "react";
import { Card } from "@/components/data/Section";
import { Table, Td, Th } from "@/components/data/Table";
import { requireMe } from "@/lib/auth/require-me";
import { cn } from "@/lib/utils";
import {
  loadSection,
  type ReadTiles,
  readTogether,
  type SectionAnswer,
  type TileNumbers,
} from "./data";
import type { HomeContext, HomeLayout } from "./model";
import { HomeSection, NotLoaded } from "./parts";
import { Slot } from "./Slot";
import {
  DECIDES,
  keyWords,
  ROLE_SECTIONS,
  type SectionId,
  sectionOf,
  type TileId,
  tileHref,
  type TileTone,
  wordsOf,
} from "./tiles";
import { partsOf, tileNote } from "./TileSection";
import { ofUnit } from "./UnitCards";

/**
 * What the panel counts and the prototype does not have, below the scorecard
 * and quieter than the rest: one line for each matter, only the parts that
 * are not 0, and every number opens its list. Two tables stand before them:
 * the branches for the two at the top, the departments for the two heads.
 */

const TONE: Readonly<Record<TileTone, string>> = {
  neutral: "",
  attention: "text-status-attention",
  critical: "text-status-critical",
};

const LINK =
  "inline-flex min-h-6 items-center gap-1.5 underline-offset-4 hover:underline focus-visible:underline";

/** A small number with its words, a link to its list. */
function Count({
  tile,
  part,
  label,
  value,
  tone = "neutral",
  note,
}: {
  tile: TileId;
  part?: string;
  label: string;
  value: number;
  tone?: TileTone;
  note?: string | null;
}) {
  return (
    <Link
      href={tileHref(tile, part)}
      data-count={part ? `${tile}:${part}` : tile}
      data-value={value}
      className={LINK}
    >
      <span
        className={cn("font-semibold tabular-nums", value > 0 && TONE[tone])}
      >
        {value}
      </span>{" "}
      <span className="text-muted-foreground text-[13px]">
        {label}
        {note ? ` (${note})` : ""}
      </span>
    </Link>
  );
}

/** One line: what it is about, and its numbers. */
export function QuietRow({
  id,
  title,
  children,
}: {
  id?: string;
  title: string;
  children: ReactNode;
}) {
  return (
    <div
      role="group"
      aria-label={title}
      data-home-section={id}
      className="grid grid-cols-1 gap-x-5 gap-y-1 py-2.5 sm:grid-cols-[13rem_minmax(0,1fr)]"
    >
      <h3 className="text-sm leading-6 font-medium">{title}</h3>
      <div className="flex min-w-0 flex-wrap items-center gap-x-5 gap-y-1 text-sm">
        {children}
      </div>
    </div>
  );
}

const Nothing = ({ children }: { children: ReactNode }) => (
  <span className="text-muted-foreground text-[13px]">{children}</span>
);

/** The lines of one section: its plain numbers together, a line for each number that has parts. */
export async function QuietSection({
  ctx,
  id,
  read = loadSection,
}: {
  ctx: HomeContext;
  id: SectionId;
  read?: ReadTiles;
}) {
  await requireMe();
  const words = sectionOf(id);
  const answer = await read(words.tiles);
  if (!answer)
    return (
      <QuietRow id={id} title={words.title}>
        <NotLoaded what="These numbers" />
      </QuietRow>
    );
  const answered = words.tiles.flatMap((tile) => {
    const numbers = answer.tiles[tile];
    return numbers ? [{ tile, numbers }] : [];
  });
  const plain = answered.filter(({ tile }) => !wordsOf(tile).keys);
  const parted = answered.filter(({ tile }) => wordsOf(tile).keys);
  return (
    <>
      {plain.length > 0 ? (
        <QuietRow id={id} title={words.title}>
          {plain.map(({ tile, numbers }) => (
            <Count
              key={tile}
              tile={tile}
              label={wordsOf(tile).short ?? wordsOf(tile).title}
              value={numbers.n}
              tone={wordsOf(tile).tone ?? "attention"}
              note={tileNote(tile, numbers, ctx.now)}
            />
          ))}
        </QuietRow>
      ) : null}
      {parted.map(({ tile, numbers }, i) => {
        const parts = partsOf(tile, numbers);
        return (
          <QuietRow
            key={tile}
            id={plain.length === 0 && i === 0 ? id : undefined}
            // A section of one number already has its name.
            title={answered.length === 1 ? words.title : wordsOf(tile).title}
          >
            {parts.length === 0 ? (
              <Nothing>{answered.length === 1 ? words.empty : "None."}</Nothing>
            ) : (
              parts.map(({ key, value }) => {
                const { label, tone } = keyWords(tile, key);
                return (
                  <Count
                    key={key}
                    tile={tile}
                    part={key}
                    label={label}
                    value={value.n}
                    tone={tone}
                    note={tileNote(tile, value, ctx.now)}
                  />
                );
              })
            )}
          </QuietRow>
        );
      })}
    </>
  );
}

// ---------------------------------------------------------------- side by side

interface Place {
  /** The key of its numbers. */
  key: string;
  name: string;
  scorecard?: string;
}

/** The same numbers for each branch or department, in columns. A number that was not answered is not 0 (G-10). */
function SideBySide({
  first,
  label,
  places,
  tiles,
  of,
  note,
}: {
  first: string;
  label: string;
  places: readonly Place[];
  tiles: readonly { tile: TileId; head: string; tone?: TileTone }[];
  of: (tile: TileId, key: string) => TileNumbers | null;
  note: (tile: TileId, key: string, value: TileNumbers) => string | null;
}) {
  return (
    <Table label={label} stack>
      <thead>
        <tr>
          <Th>{first}</Th>
          {tiles.map(({ tile, head }) => (
            <Th key={tile}>{head}</Th>
          ))}
        </tr>
      </thead>
      <tbody>
        {places.map((place) => (
          <tr key={place.key}>
            <Td l={first}>
              <span className="font-medium">{place.name}</span>
              {place.scorecard ? (
                <Link
                  href={place.scorecard}
                  aria-label={`Scorecard of ${place.name}`}
                  className="text-link flex min-h-6 w-fit items-center text-[13px] underline-offset-4 hover:underline"
                >
                  Scorecard
                </Link>
              ) : null}
            </Td>
            {tiles.map(({ tile, head, tone = "neutral" }) => {
              const value = of(tile, place.key);
              const more = value && note(tile, place.key, value);
              return (
                <Td key={tile} l={head}>
                  {value ? (
                    <>
                      <Link
                        href={tileHref(tile, place.key)}
                        data-count={`${tile}:${place.key}`}
                        data-value={value.n}
                        aria-label={`${value.n} ${head.toLowerCase()}, ${place.name}`}
                        className={cn(
                          LINK,
                          "font-medium tabular-nums",
                          value.n > 0 && TONE[tone],
                        )}
                      >
                        {value.n}
                      </Link>
                      {more ? (
                        <span className="text-muted-foreground block text-[13px]">
                          {more}
                        </span>
                      ) : null}
                    </>
                  ) : (
                    <Nothing>Not loaded</Nothing>
                  )}
                </Td>
              );
            })}
          </tr>
        ))}
      </tbody>
    </Table>
  );
}

const UNIT_TILES = [
  { tile: "unit-overdue", head: "Overdue tasks", tone: "critical" },
  { tile: "unit-alerts", head: "Open alerts", tone: "attention" },
  { tile: "unit-brands", head: "Client brands" },
  { tile: "unit-pipeline", head: "Deals in the pipeline" },
  { tile: "unit-revenue", head: "Monthly fees booked" },
] as const;
const SEVERITIES = ["critical", "high", "medium", "low"] as const;
const HEALTH = ["red", "amber", "not_reviewed", "green"] as const;

/** What a number of a branch is made of: alerts by severity, brands by health, the money. */
function unitNote(
  answer: SectionAnswer,
  now: Date,
): (tile: TileId, key: string, value: TileNumbers) => string | null {
  return (tile, unit, value) => {
    const split =
      tile === "unit-alerts"
        ? SEVERITIES
        : tile === "unit-brands"
          ? HEALTH
          : null;
    if (!split) return tileNote(tile, value, now);
    return (
      split
        .flatMap((part) => {
          const n = answer.tiles[tile]?.keys[`${unit}:${part}`]?.n ?? 0;
          return n > 0 ? [`${n} ${part.replace("_", " ")}`] : [];
        })
        .join(", ") || null
    );
  };
}

/** The branches side by side, and what belongs to none of them. The Founder's and the Business Head's. */
export async function BranchNumbers({
  ctx,
  read = loadSection,
}: {
  ctx: HomeContext;
  read?: ReadTiles;
}) {
  await requireMe();
  const answer = await read(UNIT_TILES.map(({ tile }) => tile));
  if (!answer) return <NotLoaded what="The numbers of the branches" />;
  if (!answer.units) return null;
  const outside = UNIT_TILES.some(
    ({ tile }) => (ofUnit(answer, tile, "other")?.n ?? 0) > 0,
  );
  return (
    <SideBySide
      first="Branch"
      label="The branches side by side"
      places={[
        ...answer.units.map((unit) => ({
          key: unit.code,
          name: unit.name,
          scorecard: `/kpis?unit=${unit.id}`,
        })),
        ...(outside ? [{ key: "other", name: "Outside the branches" }] : []),
      ]}
      tiles={UNIT_TILES}
      of={(tile, key) => ofUnit(answer, tile, key)}
      note={unitNote(answer, ctx.now)}
    />
  );
}

const DEPARTMENT_TILES = [
  { tile: "dept-overdue", head: "Overdue tasks", tone: "critical" },
  { tile: "dept-review", head: "Waiting for review", tone: "attention" },
  { tile: "dept-handoffs", head: "Handoffs to accept", tone: "attention" },
  { tile: "dept-alerts", head: "Open alerts", tone: "attention" },
] as const;

/** What waits in each department. The Digital Marketing Head's and the Operations Head's. */
export async function DepartmentNumbers({
  read = loadSection,
}: {
  read?: ReadTiles;
} = {}) {
  await requireMe();
  const answer = await read(DEPARTMENT_TILES.map(({ tile }) => tile));
  if (!answer) return <NotLoaded what="The departments" />;
  if (!answer.departments?.length) return null;
  return (
    <SideBySide
      first="Department"
      label="What waits in each department"
      places={answer.departments.map((department) => ({
        key: department.code,
        name: department.name,
        scorecard: `/kpis?department=${department.id}`,
      }))}
      tiles={DEPARTMENT_TILES}
      of={(tile, key) =>
        answer.tiles[tile]
          ? (answer.tiles[tile].keys[key] ?? {
              n: 0,
              amount: null,
              missing: 0,
              oldest: null,
            })
          : null
      }
      note={() => null}
    />
  );
}

/** Everything else of the role's home. Its numbers are read together, 20 a call, and come in while the rest already stands. */
export async function MoreForYou({
  ctx,
  layout,
  children,
}: {
  ctx: HomeContext;
  layout: HomeLayout;
  /** Lines of their own, before the others. */
  children?: ReactNode;
}) {
  const me = await requireMe();
  const oversees =
    me.role === "digital_marketing_head" || me.role === "operations_head";
  const branches = layout === "leadership";
  const departments = oversees && layout === "manager";
  const sections = ROLE_SECTIONS[me.role].filter((id) => !DECIDES.has(id));
  const read = readTogether([
    ...(branches ? UNIT_TILES.map(({ tile }) => tile) : []),
    ...(departments ? DEPARTMENT_TILES.map(({ tile }) => tile) : []),
    ...sections.flatMap((id) => sectionOf(id).tiles),
  ]);
  return (
    <HomeSection
      id="more"
      title="More for you"
      description="Also counted for you. Every number opens its list."
      card={false}
    >
      {branches ? (
        <Slot>
          <BranchNumbers ctx={ctx} read={read} />
        </Slot>
      ) : null}
      {departments ? (
        <Slot>
          <DepartmentNumbers read={read} />
        </Slot>
      ) : null}
      <Card tight className="gap-0 divide-y">
        {children}
        {sections.map((id) => (
          <Slot key={id} quiet>
            <QuietSection ctx={ctx} id={id} read={read} />
          </Slot>
        ))}
      </Card>
    </HomeSection>
  );
}
