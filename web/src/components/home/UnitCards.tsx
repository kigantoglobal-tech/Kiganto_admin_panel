import Link from "next/link";
import { BranchMark } from "@/components/layout/BranchMark";
import { keyId } from "@/components/threads/model";
import { ThreadBadge } from "@/components/threads/ThreadBadge";
import { requireMe } from "@/lib/auth/require-me";
import { formatRupeesCompact } from "@/lib/format";
import { type Branch, isBranch } from "@/lib/units";
import { cn } from "@/lib/utils";
import {
  type HomePlace,
  loadSection,
  type SectionAnswer,
  type TileNumbers,
} from "./data";
import { plural } from "./model";
import { NotLoaded } from "./parts";
import { type TileId, tileHref } from "./tiles";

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

/** The page of each branch. Kiganto Agency has none of its own: its departments stand side by side there. */
const PAGE: Readonly<Record<Branch, string>> = {
  agency: "/departments",
  studio: "/studio",
  ai_studio: "/ai",
  tech: "/tech",
};

/** A number of a card: a link of its own above the link of the whole card. */
const PART =
  "relative z-1 inline-flex min-h-6 items-center underline-offset-4 hover:underline focus-visible:underline";

/**
 * The four branches (P:1284): people, monthly fees, brands and overdue tasks.
 * The card opens the page of the branch, each number its list. A brand that
 * two branches work for is in both cards.
 *
 * A branch is not a remark record type (spec threads.record_type), so the
 * remarks of a card sit on the Founder's and the Business Head's own page
 * "reviews", anchored to the branch: unit:<code>.
 */
export async function UnitCards() {
  await requireMe();
  const answer = await loadSection([
    "unit-people",
    "unit-revenue",
    "unit-brands",
    "unit-overdue",
  ]);
  // Answered, but not for this role: somebody pointed it at this layout.
  if (answer && !answer.units) return null;
  return (
    <section aria-labelledby="home-units" data-home-section="units">
      <h2 id="home-units" className="sr-only">
        Business units
      </h2>
      {!answer?.units ? (
        <div className="bg-card rounded-xl border p-4">
          <NotLoaded what="The numbers of the branches" />
        </div>
      ) : (
        <ul
          role="list"
          aria-label="Business units"
          className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4"
        >
          {answer.units.map((unit) => (
            <UnitCard key={unit.code} unit={unit} answer={answer} />
          ))}
        </ul>
      )}
    </section>
  );
}

function UnitCard({
  unit,
  answer,
}: {
  unit: HomePlace;
  answer: SectionAnswer;
}) {
  const anchor = `unit:${unit.code}`;
  const of = (tile: TileId) => ofUnit(answer, tile, unit.code);
  const fees = of("unit-revenue");
  const count = (
    tile: "unit-people" | "unit-brands" | "unit-overdue",
    words: (n: number) => string,
  ) => {
    const value = of(tile)?.n ?? null;
    return (
      <Link
        href={tileHref(tile, unit.code)}
        data-count={`${tile}:${unit.code}`}
        data-value={value ?? ""}
        className={PART}
      >
        {value === null
          ? `${words(0).replace(/^0 /, "")} not loaded`
          : words(value)}
      </Link>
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
      className="bg-card group/badge hover:border-line text-muted-foreground relative flex min-w-0 flex-col rounded-xl border p-4 text-[13px]"
    >
      <div className="flex flex-wrap items-center justify-between gap-x-2">
        <span className="flex min-w-0 items-center gap-2">
          {isBranch(unit.code) ? <BranchMark branch={unit.code} /> : null}
          <h3 className="text-foreground min-w-0 text-base font-semibold wrap-anywhere">
            <Link
              href={
                isBranch(unit.code) ? PAGE[unit.code] : `/kpis?unit=${unit.id}`
              }
              className="underline-offset-4 after:absolute after:inset-0 after:rounded-xl hover:underline"
            >
              {unit.name}
            </Link>
          </h3>
        </span>
        {count("unit-people", (n) => plural(n, "person", "people"))}
      </div>
      <Link
        href={tileHref("unit-revenue", unit.code)}
        className={cn(PART, "text-foreground mt-1.5 w-fit gap-1.5")}
      >
        {fees && fees.amount !== null ? (
          <>
            <span className="text-[26px] leading-[1.3] font-semibold tracking-[-0.8px] tabular-nums">
              {formatRupeesCompact(fees.amount)}
            </span>
            <span className="text-muted-foreground"> / month</span>
          </>
        ) : (
          <span className="flex min-h-[34px] items-center text-base font-medium">
            {!fees
              ? "Fees not loaded"
              : fees.missing > 0
                ? "Fees not recorded"
                : "No fees yet"}
          </span>
        )}
      </Link>
      <div className="flex min-h-7 flex-wrap items-center gap-x-1">
        {count("unit-brands", (n) => plural(n, "brand"))}
        <span aria-hidden="true">·</span>
        {count("unit-overdue", (n) => plural(n, "overdue task"))}
        <ThreadBadge
          recordType="page"
          recordId={null}
          pageKey="reviews"
          anchor={anchor}
          label={unit.name}
          startPageKey="reviews"
          goTo="/"
          place="Business units · Overview"
          className="relative z-1 ml-auto"
        />
      </div>
      {fees && fees.amount !== null && fees.missing > 0 ? (
        <span>{plural(fees.missing, "fee")} without an amount</span>
      ) : null}
    </li>
  );
}
