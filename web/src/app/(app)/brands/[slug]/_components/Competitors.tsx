import { ExternalLink, Swords } from "lucide-react";
import type { ReactNode } from "react";
import { EmptyState } from "@/components/data/EmptyState";
import { ErrorState } from "@/components/data/ErrorState";
import { keyId } from "@/components/threads/model";
import { ThreadBadge } from "@/components/threads/ThreadBadge";
import { formatDate, formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { safeHref } from "../../_lib/brand";
import { Disclosure } from "../../_components/BrandForms";
import { Facts, Panel } from "../../_components/BrandParts";
import {
  type CompetitorRow,
  type CompetitorsLoad,
  loadCompetitors,
  type RecommendationRow,
  WEEKS,
} from "./CompetitorsData";
import {
  ArchiveCompetitorForm,
  BringCompetitorBackForm,
  CompetitorForm,
  CountsForm,
  RecommendationForm,
} from "./CompetitorsForms";
import {
  countText,
  googleLibrary,
  hasCounts,
  isClosed,
  listText,
  metaLibrary,
  RECOMMENDATION_SOURCE,
  RECOMMENDATION_STATUS,
  weekCounts,
} from "./CompetitorsModel";

interface Brand {
  id: string;
  slug: string;
  name: string;
}

/**
 * The Competitors tab (P3-T10, docs/02 F23): who the brand competes with,
 * what each runs this week and the weeks before, and the recommendations that
 * come out of it. The counts are made by hand from the two public ad
 * libraries (docs/08, G-12). Everyone who can open the brand reads; the
 * policies and functions decide who writes (G-04).
 */
export async function CompetitorsTab({ brand }: { brand: Brand }) {
  const load = await loadCompetitors(brand.id);
  if (load === null)
    return (
      <ErrorState description="The competitors could not be loaded. Try again in a moment." />
    );
  return (
    <>
      <Competitors brand={brand} load={load} />
      <Recommendations brand={brand} load={load} />
      {load.cut ? (
        <p className="text-muted-foreground text-sm">
          This brand has more competitors or recommendations than are shown
          here.
        </p>
      ) : null}
    </>
  );
}

const LIST = "flex flex-col gap-3";

function Competitors({ brand, load }: { brand: Brand; load: CompetitorsLoad }) {
  const item = (row: CompetitorRow) => (
    <CompetitorItem
      key={row.competitor.id}
      brand={brand}
      row={row}
      load={load}
    />
  );
  return (
    <Panel id="brand-competitors" title="Competitors" announces={load.mayEdit}>
      <p className="text-muted-foreground max-w-2xl text-sm">
        What each competitor runs in the week of {formatDate(load.monday)}. Open
        its ads in the two public libraries, count the active ones and note them
        here.
      </p>
      {load.active.length === 0 ? (
        <EmptyState title="No competitors yet" headingLevel={3} icon={Swords}>
          {load.mayEdit
            ? "Add the brands this client compares itself with."
            : "They appear here when the brand's Account Manager or Team Lead adds them."}
        </EmptyState>
      ) : (
        <ul aria-label="Competitors" className={LIST}>
          {load.active.map(item)}
        </ul>
      )}
      {load.mayEdit ? (
        <Disclosure label="Add a competitor">
          <CompetitorForm brandId={brand.id} />
        </Disclosure>
      ) : null}
      {load.archived.length > 0 ? (
        <Disclosure label="Archived competitors">
          <ul aria-label="Archived competitors" className={LIST}>
            {load.archived.map(item)}
          </ul>
        </Disclosure>
      ) : null}
    </Panel>
  );
}

/** Neither is a remark record type: their remarks sit on the brand, anchored to the row (docs/03 §1). */
function anchored(brand: Brand, anchor: string) {
  return keyId({
    recordType: "brand",
    recordId: brand.id,
    pageKey: null,
    anchor,
  });
}

function CompetitorItem({
  brand,
  row: { competitor, week, earlier },
  load,
}: {
  brand: Brand;
  row: CompetitorRow;
  load: CompetitorsLoad;
}) {
  const { id, name } = competitor;
  const website = safeHref(competitor.website);
  const anchor = `competitor:${id}`;
  return (
    <li
      data-competitor={id}
      data-remark-anchor={anchored(brand, anchor)}
      className="group/badge bg-card flex flex-col gap-3 rounded-xl border p-4 text-sm break-words"
    >
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <h3 className="min-w-0 flex-1 basis-40 text-base font-medium break-words">
          {name}
        </h3>
        {website ? <Outside href={website}>Website</Outside> : null}
        <Outside href={metaLibrary(competitor)}>Meta Ad Library</Outside>
        <Outside href={googleLibrary(competitor)}>
          Google Ads Transparency Center
        </Outside>
        <ThreadBadge
          recordType="brand"
          recordId={brand.id}
          anchor={anchor}
          label={`${brand.name} · competitor: ${name}`}
          startPageKey={`brand:${brand.slug}`}
          goTo={`/brands/${encodeURIComponent(brand.slug)}?tab=competitors`}
        />
      </div>
      {competitor.archived_at ? (
        <p className="text-muted-foreground">
          Archived {formatDate(competitor.archived_at)}. It is not counted any
          more.
        </p>
      ) : (
        <div data-week="">
          <Facts
            items={[
              ["Active Meta ads", countText(week?.active_ads_meta)],
              ["Active Google ads", countText(week?.active_ads_google)],
              ["Main formats", listText(week?.main_formats)],
              ["Channels", listText(week?.channels)],
              ["Posts a week", countText(week?.posts_per_week, "Not noted")],
              [
                "What they do differently",
                week?.differentiators ?? "Not noted",
              ],
              ...(week
                ? ([
                    [
                      "Counted",
                      `${formatDateTime(week.updated_at)}${week.by ? `, ${week.by}` : ""}`,
                    ],
                  ] as [string, ReactNode][])
                : []),
            ]}
          />
        </div>
      )}
      {competitor.notes ? (
        <p className="break-words whitespace-pre-line">{competitor.notes}</p>
      ) : null}
      {earlier.length > 0 ? (
        <Disclosure label={`Earlier weeks of ${name}`}>
          <EarlierWeeks name={name} earlier={earlier} />
        </Disclosure>
      ) : null}
      {competitor.archived_at ? (
        load.mayEdit ? (
          <BringCompetitorBackForm id={id} name={name} />
        ) : null
      ) : (
        <>
          {load.mayCount ? (
            <Disclosure label={`Count this week for ${name}`}>
              <CountsForm
                id={id}
                name={name}
                week={weekCounts(load.monday, week)}
              />
            </Disclosure>
          ) : null}
          {load.mayEdit ? (
            <>
              <Disclosure label={`Edit ${name}`}>
                <CompetitorForm brandId={brand.id} competitor={competitor} />
              </Disclosure>
              <Disclosure label={`Archive ${name}`}>
                <ArchiveCompetitorForm id={id} name={name} />
              </Disclosure>
            </>
          ) : null}
        </>
      )}
    </li>
  );
}

function Outside({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="text-link inline-flex min-h-6 items-center gap-1 font-medium underline underline-offset-4"
    >
      {children}
      <span className="sr-only"> (opens in a new tab)</span>
      <ExternalLink aria-hidden="true" className="size-3.5" />
    </a>
  );
}

const CELL = "px-3 py-2 text-left align-top";

function EarlierWeeks({
  name,
  earlier,
}: {
  name: string;
  earlier: CompetitorRow["earlier"];
}) {
  const label = `Earlier weeks of ${name}, newest first`;
  return (
    <>
      {/* relative: hidden text inside would otherwise widen the page at 375 px. */}
      <div
        role="region"
        aria-label={label}
        tabIndex={0}
        className="focus-visible:ring-ring/50 relative overflow-x-auto rounded-lg border outline-none focus-visible:ring-3"
      >
        <table className="w-full text-sm">
          <caption className="sr-only">{label}</caption>
          <thead className="text-muted-foreground text-xs">
            <tr className="border-b">
              {["Week of", "Meta ads", "Google ads", "Posts a week"].map(
                (head, i) => (
                  <th
                    key={head}
                    scope="col"
                    className={cn(CELL, i > 0 && "text-right")}
                  >
                    {head}
                  </th>
                ),
              )}
              {["Formats", "Channels", "What they did differently"].map(
                (head) => (
                  <th key={head} scope="col" className={CELL}>
                    {head}
                  </th>
                ),
              )}
            </tr>
          </thead>
          <tbody className="divide-y">
            {earlier.map((week) => (
              <tr key={week.captured_on}>
                <th
                  scope="row"
                  className={cn(CELL, "font-medium whitespace-nowrap")}
                >
                  {formatDate(week.captured_on)}
                </th>
                {hasCounts(week) ? (
                  <>
                    {[week.active_ads_meta, week.active_ads_google].map(
                      (ads, i) => (
                        <td
                          key={i}
                          className={cn(CELL, "text-right tabular-nums")}
                        >
                          {countText(ads, "Not counted")}
                        </td>
                      ),
                    )}
                    <td className={cn(CELL, "text-right tabular-nums")}>
                      {countText(week.posts_per_week, "Not noted")}
                    </td>
                    <td className={CELL}>{listText(week.main_formats)}</td>
                    <td className={CELL}>{listText(week.channels)}</td>
                    <td className={cn(CELL, "min-w-48 break-words")}>
                      {week.differentiators ?? "Not noted"}
                    </td>
                  </>
                ) : (
                  <td colSpan={6} className={cn(CELL, "text-muted-foreground")}>
                    Not counted
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-muted-foreground mt-2">
        {earlier.length >= WEEKS - 1
          ? `Only the newest ${WEEKS - 1} lines are shown. `
          : ""}
        A week with no line was not counted.
      </p>
    </>
  );
}

function Recommendations({
  brand,
  load: { recommendations, mayEdit },
}: {
  brand: Brand;
  load: CompetitorsLoad;
}) {
  const item = (row: RecommendationRow) => (
    <RecommendationItem
      key={row.id}
      brand={brand}
      row={row}
      mayEdit={mayEdit}
    />
  );
  return (
    <Panel
      id="brand-recommendations"
      title="Recommendations"
      announces={mayEdit}
    >
      {recommendations === null ? (
        <ErrorState description="The recommendations could not be loaded. Try again in a moment." />
      ) : (
        <>
          {recommendations.open.length === 0 ? (
            <p className="text-muted-foreground text-sm">
              Nothing open. Gaps found in the competitors go here, so they are
              acted on early.
            </p>
          ) : (
            <ul aria-label="Open recommendations" className={LIST}>
              {recommendations.open.map(item)}
            </ul>
          )}
          {mayEdit ? (
            <Disclosure label="Add a recommendation">
              <RecommendationForm brand={brand} />
            </Disclosure>
          ) : null}
          {recommendations.closed.length > 0 ? (
            <Disclosure label="Done and rejected recommendations">
              <ul
                aria-label="Done and rejected recommendations"
                className={LIST}
              >
                {recommendations.closed.map(item)}
              </ul>
            </Disclosure>
          ) : null}
        </>
      )}
    </Panel>
  );
}

/** Long enough to tell two apart in a label. */
function short(text: string): string {
  const line = text.replace(/\s+/g, " ");
  return line.length > 60 ? `${line.slice(0, 59)}…` : line;
}

function RecommendationItem({
  brand,
  row,
  mayEdit,
}: {
  brand: Brand;
  row: RecommendationRow;
  mayEdit: boolean;
}) {
  const anchor = `recommendation:${row.id}`;
  return (
    <li
      data-recommendation={row.status}
      data-remark-anchor={anchored(brand, anchor)}
      className="group/badge bg-card flex flex-col gap-2 rounded-xl border p-4 text-sm"
    >
      <div className="flex flex-wrap items-start gap-3">
        <p className="min-w-0 flex-1 basis-40 break-words whitespace-pre-line">
          {row.text}
        </p>
        <span
          className={cn(
            "bg-card inline-flex h-5 shrink-0 items-center rounded-full border px-2 text-xs leading-none font-medium",
            isClosed(row.status) && "text-muted-foreground",
          )}
        >
          {RECOMMENDATION_STATUS[row.status]}
        </span>
        <ThreadBadge
          recordType="brand"
          recordId={brand.id}
          anchor={anchor}
          label={`${brand.name} · recommendation: ${short(row.text)}`}
          startPageKey={`brand:${brand.slug}`}
          goTo={`/brands/${encodeURIComponent(brand.slug)}?tab=competitors`}
        />
      </div>
      <p className="text-muted-foreground text-xs">
        Added {formatDate(row.created_at)}
        {row.by ? ` by ${row.by}` : ""} · From:{" "}
        {row.source ? RECOMMENDATION_SOURCE[row.source] : "Not noted"}
        {row.updated_at === row.created_at
          ? ""
          : ` · Last changed ${formatDate(row.updated_at)}`}
      </p>
      {mayEdit ? (
        <Disclosure label={`Update: ${short(row.text)}`}>
          <RecommendationForm brand={brand} row={row} />
        </Disclosure>
      ) : null}
    </li>
  );
}
