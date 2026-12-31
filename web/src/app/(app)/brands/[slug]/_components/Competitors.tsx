import { Chip } from "@/components/data/Chip";
import { ExternalLink, Swords } from "lucide-react";
import type { ReactNode } from "react";
import { CardGrid, Cols } from "@/components/data/Cols";
import { EmptyState } from "@/components/data/EmptyState";
import { ErrorState } from "@/components/data/ErrorState";
import { FormCard } from "@/components/data/FormCard";
import { ScrollRegion } from "@/components/data/ScrollRegion";
import { Card } from "@/components/data/Section";
import { Table, Td, Th } from "@/components/data/Table";
import { keyId } from "@/components/threads/model";
import { BEHIND_TEXT } from "@/components/threads/behind-text";
import { ThreadBadge } from "@/components/threads/ThreadBadge";
import { buttonVariants } from "@/components/ui/button";
import type { Me } from "@/lib/auth/me";
import { formatDate, formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { safeHref } from "../../_lib/brand";
import { Disclosure } from "../../_components/BrandForms";
import { Panel } from "../../_components/BrandParts";
import {
  type Channel,
  loadChannels,
  loadOwnRow,
  type OwnRow,
} from "./ChannelsData";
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
 * Competitors and channels (P3-T10, docs/02 F23): how each channel of the
 * brand does, who it competes with, what each runs this week beside the brand
 * itself, the weeks before, and the recommendations that come out of it. The counts are made by hand from the two public ad
 * libraries (docs/08, G-12). Everyone who can open the brand reads; the
 * policies and functions decide who writes (G-04).
 */
export async function CompetitorsTab({ me, brand }: { me: Me; brand: Brand }) {
  const [load, channels, own] = await Promise.all([
    loadCompetitors(brand.id),
    loadChannels(me, brand),
    loadOwnRow(me, brand),
  ]);
  return (
    <>
      <Channels name={brand.name} channels={channels} />
      {load === null ? (
        <ErrorState description="The competitors could not be loaded. Try again in a moment." />
      ) : (
        <>
          <Competitors brand={brand} load={load} own={own} />
          <Recommendations brand={brand} load={load} />
          {load.cut ? (
            <p className="text-muted-foreground text-sm">
              This brand has more competitors or recommendations than are shown
              here.
            </p>
          ) : null}
        </>
      )}
    </>
  );
}

/** Each platform by itself, for this brand only (P:767). */
export function Channels({
  name,
  channels,
}: {
  name: string;
  channels: readonly Channel[];
}) {
  return (
    <Panel
      id="brand-channels"
      title={`Channels for ${name}`}
      lede="Each platform separately, for this brand only. The change is against the brand's own 28 days before."
    >
      <CardGrid label={`Channels for ${name}`} size="wide">
        {channels.map((channel) => (
          <div
            key={channel.name}
            data-channel={channel.name}
            data-card=""
            className="bg-card flex min-w-0 flex-col gap-2 rounded-xl border p-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-medium">{channel.name}</h3>
              <Chip tone={channel.tone === "neutral" ? null : channel.tone}>
                {channel.state}
              </Chip>
            </div>
            {channel.value === null ? null : (
              <p className="text-2xl font-semibold tracking-tight tabular-nums">
                {channel.value.toLocaleString("en-IN")}
              </p>
            )}
            <p className="text-muted-foreground text-[13px]">
              {channel.text}
              {channel.value === null ? null : (
                <>
                  {" · "}
                  <span
                    className={
                      channel.change !== null && channel.change < 0
                        ? "text-status-critical font-medium"
                        : undefined
                    }
                  >
                    {channel.change === null
                      ? "nothing earlier to compare with"
                      : `${channel.change > 0 ? "+" : channel.change < 0 ? "−" : ""}${Math.abs(channel.change)}% against the 28 days before`}
                  </span>
                </>
              )}
            </p>
            {channel.href ? (
              <a
                href={channel.href}
                target="_blank"
                rel="noopener noreferrer"
                className={cn(
                  buttonVariants({ variant: "outline", size: "sm" }),
                  "mt-auto w-fit",
                )}
              >
                Open {channel.name}{" "}
                <span className="sr-only">(opens in a new tab)</span>
                <ExternalLink aria-hidden="true" />
              </a>
            ) : null}
          </div>
        ))}
      </CardGrid>
    </Panel>
  );
}

const LIST = "flex flex-col gap-3";
const COLUMNS = 8;

function Competitors({
  brand,
  load,
  own,
}: {
  brand: Brand;
  load: CompetitorsLoad;
  own: OwnRow;
}) {
  return (
    <Panel
      id="brand-competitors"
      title="Competitors"
      announces
      lede={`What each competitor runs in the week of ${formatDate(load.monday)}. Open its ads in the two public libraries, count the active ones and note them here.`}
    >
      {load.active.length === 0 ? (
        <EmptyState title="No competitors yet" headingLevel={3} icon={Swords}>
          {load.mayEdit
            ? "Add the brands this client compares itself with."
            : "They appear here when the brand's Account Manager or Team Lead adds them."}
        </EmptyState>
      ) : (
        <Table label={`${brand.name} and its competitors`} stack>
          <thead>
            <tr>
              <Th>Brand</Th>
              <Th num>Active ads</Th>
              <Th>Main formats</Th>
              <Th>Channels</Th>
              <Th num>Posts a week</Th>
              <Th>What they do differently</Th>
              <Th>Ad libraries</Th>
              <Th>
                <span className="sr-only">Remarks</span>
              </Th>
            </tr>
          </thead>
          <OwnLine brand={brand} own={own} />
          {load.active.map((row) => (
            <CompetitorItem
              key={row.competitor.id}
              brand={brand}
              row={row}
              load={load}
            />
          ))}
        </Table>
      )}
      {load.mayEdit ? (
        <Disclosure label="Add a competitor">
          <CompetitorForm brandId={brand.id} />
        </Disclosure>
      ) : null}
      {load.archived.length > 0 ? (
        <Disclosure label="Archived competitors">
          <ul aria-label="Archived competitors" className={LIST}>
            {load.archived.map((row) => (
              <ArchivedItem
                key={row.competitor.id}
                brand={brand}
                row={row}
                mayEdit={load.mayEdit}
              />
            ))}
          </ul>
        </Disclosure>
      ) : null}
    </Panel>
  );
}

/** Two counts in one cell: the platforms are counted apart, never added up. */
function Ads({
  meta,
  google,
  missing,
}: {
  meta: number | null | undefined;
  google: number | null | undefined;
  missing: string;
}) {
  return (
    <>
      <span className="block whitespace-nowrap">
        Meta: {countText(meta, missing)}
      </span>
      <span className="block whitespace-nowrap">
        Google: {countText(google, missing)}
      </span>
    </>
  );
}

/** The brand itself, first, so the others can be read against it. */
function OwnLine({ brand, own }: { brand: Brand; own: OwnRow }) {
  return (
    <tbody data-own-row="">
      <tr className="bg-surface-2">
        <Td l="Brand">
          <span className="font-medium">{brand.name}</span>{" "}
          <Chip>This brand</Chip>
        </Td>
        <Td l="Active ads" num>
          <Ads meta={own.meta} google={own.google} missing="not known" />
        </Td>
        <Td l="Main formats">{listText(own.formats, "Not known")}</Td>
        <Td l="Channels">{listText(own.channels, "Not known")}</Td>
        <Td l="Posts a week" num>
          {countText(own.posts, "Not known")}
        </Td>
        <Td l="What they do differently">
          <span className="text-muted-foreground">Compare with the others</span>
        </Td>
        <Td l="Ad libraries">
          <Libraries
            of={{
              name: brand.name,
              meta_page_id: null,
              google_advertiser_id: null,
            }}
          />
        </Td>
        <Td />
      </tr>
    </tbody>
  );
}

function Libraries({
  of,
}: {
  of: Parameters<typeof metaLibrary>[0] & Parameters<typeof googleLibrary>[0];
}) {
  const link = (href: string, short: string, name: string) => (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className={buttonVariants({ variant: "outline", size: "sm" })}
    >
      {short}{" "}
      <span className="sr-only">
        {name}, {of.name} (opens in a new tab)
      </span>
    </a>
  );
  return (
    <span className="flex flex-wrap gap-1.5">
      {link(metaLibrary(of), "Meta", "Ad Library")}
      {link(googleLibrary(of), "Google", "Ads Transparency Center")}
    </span>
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

/** One competitor: its week beside the others, and below it what one can do and the weeks before. */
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
    <tbody
      data-competitor={id}
      data-remark-anchor={anchored(brand, anchor)}
      className="group/badge"
    >
      <tr data-week="">
        <Td l="Brand">
          <h3 className="text-sm font-medium wrap-anywhere">{name}</h3>
          {website ? <Outside href={website}>Website</Outside> : null}
        </Td>
        <Td l="Active ads" num>
          <Ads
            meta={week?.active_ads_meta}
            google={week?.active_ads_google}
            missing="not counted yet"
          />
        </Td>
        <Td l="Main formats">{listText(week?.main_formats)}</Td>
        <Td l="Channels">{listText(week?.channels)}</Td>
        <Td l="Posts a week" num>
          {countText(week?.posts_per_week, "Not noted")}
        </Td>
        <Td l="What they do differently" className="wrap-anywhere">
          {week?.differentiators ?? "Not noted"}
        </Td>
        <Td l="Ad libraries">
          <Libraries of={competitor} />
        </Td>
        <Td>
          <ThreadBadge
            recordType="brand"
            recordId={brand.id}
            anchor={anchor}
            label={`${brand.name} · competitor: ${name}`}
            startPageKey={`brand:${brand.slug}`}
            goTo={`/brands/${encodeURIComponent(brand.slug)}?tab=competitors`}
          />
        </Td>
      </tr>
      <tr>
        <td colSpan={COLUMNS}>
          {/* Stays in sight when the table scrolls sideways. */}
          <div className="sticky left-0 flex max-w-3xl min-w-0 flex-col gap-2 pb-1">
            {competitor.notes ? (
              <p className="wrap-anywhere whitespace-pre-line">
                {competitor.notes}
              </p>
            ) : null}
            <p className="text-muted-foreground text-[13px]" data-counted="">
              {week
                ? `Counted ${formatDateTime(week.updated_at)}${week.by ? `, ${week.by}` : ""}`
                : "Nobody has counted this week yet."}
            </p>
            <div className="flex flex-wrap gap-2">
              {load.mayCount ? (
                <Disclosure label="Count this week" about={name}>
                  <CountsForm
                    id={id}
                    name={name}
                    week={weekCounts(load.monday, week)}
                  />
                </Disclosure>
              ) : null}
              {earlier.length > 0 ? (
                <Disclosure label="Earlier weeks" about={name}>
                  <EarlierWeeks name={name} earlier={earlier} />
                </Disclosure>
              ) : null}
              {load.mayEdit ? (
                <>
                  <Disclosure label="Edit" about={name}>
                    <CompetitorForm
                      brandId={brand.id}
                      competitor={competitor}
                    />
                  </Disclosure>
                  <Disclosure label="Archive" about={name}>
                    <ArchiveCompetitorForm id={id} name={name} />
                  </Disclosure>
                </>
              ) : null}
            </div>
          </div>
        </td>
      </tr>
    </tbody>
  );
}

function ArchivedItem({
  brand,
  row: { competitor, earlier },
  mayEdit,
}: {
  brand: Brand;
  row: CompetitorRow;
  mayEdit: boolean;
}) {
  const { id, name } = competitor;
  const website = safeHref(competitor.website);
  const anchor = `competitor:${id}`;
  return (
    <li
      data-competitor={id}
      data-remark-anchor={anchored(brand, anchor)}
      className="group/badge bg-card flex flex-col gap-3 rounded-xl border p-4 text-sm"
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <h3 className="min-w-0 text-base font-medium wrap-anywhere">{name}</h3>
        {website ? <Outside href={website}>Website</Outside> : null}
        <Libraries of={competitor} />
        <ThreadBadge
          recordType="brand"
          recordId={brand.id}
          anchor={anchor}
          label={`${brand.name} · competitor: ${name}`}
          startPageKey={`brand:${brand.slug}`}
          goTo={`/brands/${encodeURIComponent(brand.slug)}?tab=competitors`}
        />
      </div>
      <p className="text-muted-foreground">
        Archived {formatDate(competitor.archived_at)}. It is not counted any
        more.
      </p>
      {competitor.notes ? (
        <p className="wrap-anywhere whitespace-pre-line">{competitor.notes}</p>
      ) : null}
      {earlier.length > 0 ? (
        <Disclosure label="Earlier weeks" about={name}>
          <EarlierWeeks name={name} earlier={earlier} />
        </Disclosure>
      ) : null}
      {mayEdit ? <BringCompetitorBackForm id={id} name={name} /> : null}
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
      <ScrollRegion label={label} className="rounded-lg border">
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
      </ScrollRegion>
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
    <Panel id="brand-recommendations" title="Recommendations" announces>
      <Cols
        main={
          recommendations === null ? (
            <ErrorState description="The recommendations could not be loaded. Try again in a moment." />
          ) : (
            <>
              {recommendations.open.length === 0 ? (
                <Card>
                  <p className="text-muted-foreground text-sm">
                    Nothing open. Gaps found in the competitors go here, so they
                    are acted on early.
                  </p>
                </Card>
              ) : (
                <ul aria-label="Open recommendations" className={LIST}>
                  {recommendations.open.map(item)}
                </ul>
              )}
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
          )
        }
        side={
          mayEdit && recommendations !== null ? (
            <FormCard title="Add a recommendation">
              <RecommendationForm brand={brand} />
            </FormCard>
          ) : null
        }
      />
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
          {row.text}{" "}
          <span className={BEHIND_TEXT}>
            <ThreadBadge
              recordType="brand"
              recordId={brand.id}
              anchor={anchor}
              label={`${brand.name} · recommendation: ${short(row.text)}`}
              startPageKey={`brand:${brand.slug}`}
              goTo={`/brands/${encodeURIComponent(brand.slug)}?tab=competitors`}
              follows
            />
          </span>
        </p>
        <Chip
          className={isClosed(row.status) ? "text-muted-foreground" : undefined}
        >
          {RECOMMENDATION_STATUS[row.status]}
        </Chip>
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
