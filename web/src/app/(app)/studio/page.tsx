import { Clapperboard, Plus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import {
  istToday,
  one,
  type SearchParams,
  UUID,
} from "@/app/(app)/decisions/_lib/registers";
import { loadAlertBadges } from "@/app/(app)/tasks/_shared/alert-badges";
import { EmptyState } from "@/components/data/EmptyState";
import { ErrorState } from "@/components/data/ErrorState";
import { FilterBar } from "@/components/data/FilterBar";
import { NoAccess } from "@/components/data/NoAccess";
import { Page, PageHead } from "@/components/data/Page";
import { pillClass } from "@/components/data/pill";
import { PageBar } from "@/components/layout/PageBar";
import { buttonVariants } from "@/components/ui/button";
import { SavedViews } from "@/components/views/SavedViews";
import { requireMe } from "@/lib/auth/require-me";
import { enumLabel, ENUM_VALUES, isEnumValue } from "@/lib/enums";
import { StudioBoard } from "./_components/Board";
import { StudioOverview } from "./_components/Overview";
import {
  BOARD_LIMIT,
  canFile,
  DELIVERED_DAYS,
  loadBoard,
  loadOptions,
  loadReadyItems,
  loadReplacementDays,
  loadReplacements,
  loadStudioMonth,
  type StudioFilters,
} from "./_lib/data";
import { studioAccess } from "./_lib/model";

export const metadata: Metadata = { title: "Kiganto Studio · Kiganto OS" };

const LEDE =
  "What each brand bought this month, what the production team has delivered, and which ads need replacing. The work itself is on the production board.";

function readFilters(
  params: Record<string, string | string[] | undefined>,
): StudioFilters {
  const id = (name: string) => {
    const value = one(params[name]);
    return value && UUID.test(value) ? value : null;
  };
  const type = one(params.type) ?? "";
  const stage = one(params.stage) ?? "";
  return {
    brand: id("brand"),
    category: id("category"),
    owner: id("owner"),
    type: isEnumValue("studio_type", type) ? type : null,
    stage: isEnumValue("studio_stage", stage) ? stage : null,
    late: one(params.late) === "1",
  };
}

/**
 * /studio (docs/02 F13, docs/09 §4, prototype P:1391-1396): the month of
 * Studio first, the production board under its own tab. A link with a filter
 * opens the board: the brand page and saved views link that way. RLS decides
 * every row.
 */
export default async function StudioPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const me = await requireMe();
  if (!studioAccess(me.role)) {
    return (
      <Page>
        <PageHead title="Kiganto Studio" lede={LEDE} />
        <NoAccess />
      </Page>
    );
  }
  const params = await searchParams;
  const filters = readFilters(params);
  const board =
    one(params.tab) === "board" || Object.values(filters).some(Boolean);
  const files = await canFile();
  return (
    <Page>
      <PageHead
        above={<PageBar pageKey="studio" />}
        title="Kiganto Studio"
        lede={LEDE}
        actions={
          <>
            <Link
              href="/studio/categories"
              className={buttonVariants({ variant: "outline" })}
            >
              Categories
            </Link>
            {files ? (
              <Link href="/studio/new" className={buttonVariants()}>
                <Plus aria-hidden="true" />
                New item
              </Link>
            ) : null}
          </>
        }
      >
        <nav aria-label="Studio views" className="flex flex-wrap gap-1">
          {(
            [
              ["/studio", "Overview", !board],
              ["/studio?tab=board", "Production board", board],
            ] as const
          ).map(([href, label, active]) => (
            <Link
              key={href}
              href={href}
              aria-current={active ? "page" : undefined}
              className={pillClass(active)}
            >
              {label}
            </Link>
          ))}
        </nav>
      </PageHead>
      {board ? await boardPart(filters, files) : await overviewPart(files)}
    </Page>
  );
}

async function overviewPart(files: boolean) {
  const today = istToday();
  const [month, replacements, days] = await Promise.all([
    loadStudioMonth(today),
    loadReplacements(),
    loadReplacementDays(),
  ]);
  const [items, alerts] = await Promise.all([
    loadReadyItems(
      (replacements ?? [])
        .filter((row) => row.status === "accepted" && row.may)
        .map((row) => row.brand_id),
    ),
    loadAlertBadges(
      "monthly_deliverable",
      (month?.lines ?? []).map((line) => line.id),
    ),
  ]);
  return (
    <StudioOverview
      month={month}
      replacements={replacements}
      items={items}
      days={days}
      alerts={alerts}
      today={today}
      files={files}
    />
  );
}

async function boardPart(filters: StudioFilters, files: boolean) {
  const today = istToday();
  const [items, options] = await Promise.all([
    loadBoard(filters, today),
    loadOptions(),
  ]);
  const alerts = items
    ? await loadAlertBadges(
        "studio_item",
        items.map((item) => item.id),
      )
    : new Map();
  const filtered = Object.values(filters).some(Boolean);
  return (
    <div className="flex min-w-0 flex-col gap-4">
      {options ? (
        <FilterBar
          action="/studio"
          label="Filter the board"
          keep={{ tab: "board" }}
          filters={[
            {
              name: "brand",
              label: "Brand",
              all: "All brands",
              options: options.brands,
              value: filters.brand,
            },
            {
              name: "category",
              label: "Category",
              all: "All categories",
              options: options.categories.map((c) => ({
                id: c.id,
                label: c.name,
              })),
              value: filters.category,
            },
            {
              name: "type",
              label: "Type",
              all: "All types",
              options: ENUM_VALUES.studio_type.map((t) => ({
                id: t,
                label: enumLabel("studio_type", t),
              })),
              value: filters.type,
            },
            {
              name: "owner",
              label: "Owner",
              all: "Everyone",
              options: options.owners,
              value: filters.owner,
            },
            {
              name: "stage",
              label: "Stage",
              all: "Current work",
              options: ENUM_VALUES.studio_stage.map((s) => ({
                id: s,
                label: enumLabel("studio_stage", s),
              })),
              value: filters.stage,
            },
            {
              name: "late",
              label: "Delivery",
              all: "Late or not",
              options: [{ id: "1", label: "Late only" }],
              value: filters.late ? "1" : null,
            },
          ]}
        >
          <SavedViews page="studio" />
        </FilterBar>
      ) : (
        <div className="flex flex-wrap items-center gap-3">
          <p role="alert" className="text-muted-foreground text-sm">
            The filters could not be loaded. Reload the page to try again.
          </p>
          <SavedViews page="studio" />
        </div>
      )}

      {items === null ? (
        <ErrorState description="The board could not be loaded. Nothing that was saved is lost. Try again in a moment." />
      ) : items.length === 0 ? (
        <EmptyState
          title={
            filtered ? "No items match these filters" : "No studio items yet"
          }
          icon={Clapperboard}
        >
          {filtered
            ? "Clear a filter to see more."
            : files
              ? "Use New item to add the first one. It starts at Brief."
              : "Items show here once the Studio team adds them."}
        </EmptyState>
      ) : (
        <>
          <StudioBoard
            items={items}
            stage={filters.stage}
            today={today}
            alerts={alerts}
          />
          <p className="text-muted-foreground text-xs">
            {items.length >= BOARD_LIMIT
              ? `Showing the first ${BOARD_LIMIT} items by due date. Use the filters to see the rest. `
              : ""}
            {filters.stage
              ? ""
              : `Delivered items stay here for ${DELIVERED_DAYS} days. Choose a stage to see all of its items.`}
          </p>
        </>
      )}
    </div>
  );
}
