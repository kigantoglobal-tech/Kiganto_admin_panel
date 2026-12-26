import Link from "next/link";
import { requireMe } from "@/lib/auth/require-me";
import { loadSection } from "./data";
import { CountTile, HomeSection, NotLoaded, TileRow } from "./parts";
import { type TileId, tileHref } from "./tiles";

const NUMBERS: readonly (readonly [
  TileId,
  string,
  "attention" | "critical",
])[] = [
  ["dept-overdue", "Overdue tasks", "critical"],
  ["dept-review", "Waiting for review", "attention"],
  ["dept-handoffs", "Handoffs to accept", "attention"],
  ["dept-alerts", "Open alerts", "attention"],
];

/**
 * The departments a Digital Marketing Head or Operations Head oversees, side
 * by side (docs/04 §2): the same four numbers for each, also for one without
 * any work, and the way to its scorecard.
 */
export async function Departments({ title }: { title: string }) {
  await requireMe();
  const answer = await loadSection(NUMBERS.map(([tile]) => tile));
  if (!answer)
    return (
      <HomeSection id="departments" title={title}>
        <NotLoaded what="The departments" />
      </HomeSection>
    );
  if (!answer.departments) return null;
  return (
    <HomeSection id="departments" title={title}>
      {answer.departments.length === 0 ? (
        <p className="text-muted-foreground text-sm">
          No departments are shared with you yet. The Business Head gives you
          the units you oversee.
        </p>
      ) : (
        <ul
          aria-label="Departments"
          className="grid grid-cols-1 gap-3 md:grid-cols-2 2xl:grid-cols-4"
        >
          {answer.departments.map((department) => (
            <li
              key={department.code}
              data-department={department.code}
              className="flex flex-col gap-3 rounded-lg border p-3"
            >
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="min-w-0 text-sm font-semibold wrap-anywhere">
                  {department.name}
                </h3>
                <Link
                  href={`/kpis?department=${department.id}`}
                  aria-label={`Scorecard of ${department.name}`}
                  className="text-link text-sm underline-offset-4 hover:underline"
                >
                  Scorecard
                </Link>
              </div>
              <TileRow label={`${department.name} work`}>
                {NUMBERS.map(([tile, label, tone]) => (
                  <CountTile
                    key={tile}
                    label={label}
                    value={
                      answer.tiles[tile]
                        ? (answer.tiles[tile].keys[department.code]?.n ?? 0)
                        : null
                    }
                    href={tileHref(tile, department.code)}
                    countKey={`${tile}:${department.code}`}
                    tone={tone}
                  />
                ))}
              </TileRow>
            </li>
          ))}
        </ul>
      )}
    </HomeSection>
  );
}
