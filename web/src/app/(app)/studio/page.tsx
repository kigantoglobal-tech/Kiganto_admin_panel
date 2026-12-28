import { Clapperboard, Plus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import {
  istToday,
  one,
  type SearchParams,
  UUID,
} from "@/app/(app)/decisions/_lib/registers";
import type { Option } from "@/app/(app)/tasks/_components/BlockerForms";
import { INPUT } from "@/app/(app)/tasks/_components/fieldStyle";
import { loadAlertBadges } from "@/app/(app)/tasks/_shared/alert-badges";
import { EmptyState } from "@/components/data/EmptyState";
import { ErrorState } from "@/components/data/ErrorState";
import { NoAccess } from "@/components/data/NoAccess";
import { PageRemarksBar } from "@/components/threads/PageRemarksBar";
import { Button, buttonVariants } from "@/components/ui/button";
import { SavedViews } from "@/components/views/SavedViews";
import { requireMe } from "@/lib/auth/require-me";
import { enumLabel, ENUM_VALUES, isEnumValue } from "@/lib/enums";
import { StudioBoard } from "./_components/Board";
import {
  BOARD_LIMIT,
  canFile,
  DELIVERED_DAYS,
  loadBoard,
  loadOptions,
  type StudioFilters,
} from "./_lib/data";
import { studioAccess } from "./_lib/model";

export const metadata: Metadata = { title: "Kiganto Studio · Kiganto OS" };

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

function Filter({
  name,
  label,
  all,
  options,
  value,
}: {
  name: string;
  label: string;
  all: string;
  options: Option[];
  value: string | null;
}) {
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={`filter-${name}`} className="text-xs font-medium">
        {label}
      </label>
      <select
        id={`filter-${name}`}
        name={name}
        defaultValue={value ?? ""}
        className={`${INPUT} max-w-48`}
      >
        <option value="">{all}</option>
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.label}
          </option>
        ))}
      </select>
    </div>
  );
}

/**
 * /studio (docs/02 F13, docs/09 §4): the production board by stage. Filters
 * live in the URL, so a view can be shared. RLS decides every row.
 */
export default async function StudioPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const me = await requireMe();
  if (!studioAccess(me.role)) {
    return (
      <div className="flex flex-col gap-6">
        <h1 className="text-2xl font-semibold">Kiganto Studio</h1>
        <NoAccess />
      </div>
    );
  }
  const filters = readFilters(await searchParams);
  const today = istToday();
  const [items, options, files] = await Promise.all([
    loadBoard(filters, today),
    loadOptions(),
    canFile(),
  ]);
  const alerts = items
    ? await loadAlertBadges(
        "studio_item",
        items.map((item) => item.id),
      )
    : new Map();
  const filtered = Object.values(filters).some(Boolean);

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold">Kiganto Studio</h1>
        <div className="flex flex-wrap items-center gap-2">
          <PageRemarksBar pageKey="studio" />
          <SavedViews page="studio" />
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
        </div>
      </div>

      {options ? (
        <form
          key={JSON.stringify(filters)}
          method="get"
          action="/studio"
          aria-label="Filter the board"
          className="flex flex-wrap items-end gap-3"
        >
          <Filter
            name="brand"
            label="Brand"
            all="All brands"
            options={options.brands}
            value={filters.brand}
          />
          <Filter
            name="category"
            label="Category"
            all="All categories"
            options={options.categories.map((c) => ({
              id: c.id,
              label: c.name,
            }))}
            value={filters.category}
          />
          <Filter
            name="type"
            label="Type"
            all="All types"
            options={ENUM_VALUES.studio_type.map((t) => ({
              id: t,
              label: enumLabel("studio_type", t),
            }))}
            value={filters.type}
          />
          <Filter
            name="owner"
            label="Owner"
            all="Everyone"
            options={options.owners}
            value={filters.owner}
          />
          <Filter
            name="stage"
            label="Stage"
            all="Current work"
            options={ENUM_VALUES.studio_stage.map((s) => ({
              id: s,
              label: enumLabel("studio_stage", s),
            }))}
            value={filters.stage}
          />
          <label className="flex h-9 items-center gap-2 text-sm">
            <input
              type="checkbox"
              name="late"
              value="1"
              defaultChecked={filters.late}
              className="size-4"
            />
            Late only
          </label>
          <Button type="submit" variant="outline">
            Apply filters
          </Button>
          {filtered ? (
            <Link
              href="/studio"
              className="text-link text-sm leading-9 underline-offset-4 hover:underline"
            >
              Clear filters
            </Link>
          ) : null}
        </form>
      ) : (
        <p role="alert" className="text-muted-foreground text-sm">
          The filters could not be loaded. Reload the page to try again.
        </p>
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
