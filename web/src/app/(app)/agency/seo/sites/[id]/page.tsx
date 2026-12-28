import type { Metadata } from "next";
import {
  istToday,
  one,
  type SearchParams,
  UUID,
} from "@/app/(app)/decisions/_lib/registers";
import { FilterLink } from "@/app/(app)/tasks/_components/BlockerHandoffNav";
import { brandText } from "@/app/(app)/tasks/_lib/access";
import { BarChart } from "@/components/data/BarChart";
import { ErrorState } from "@/components/data/ErrorState";
import { Figure, Figures } from "@/components/data/Figures";
import { FormCard } from "@/components/data/FormCard";
import { LinkChips } from "@/components/data/LinkChips";
import { Page, PageHead } from "@/components/data/Page";
import { Card, Section } from "@/components/data/Section";
import { requireMe } from "@/lib/auth/require-me";
import { formatDate } from "@/lib/format";
import {
  BackLink,
  Facts,
  RightsUnknown,
} from "../../../influencers/_components/parts";
import { loadCampaignOptions as loadBrandsAndOwners } from "../../../influencers/_lib/data";
import { withCurrent } from "../../../influencers/_lib/model";
import {
  AddIssueForm,
  AddKeywordForm,
  SiteForm,
} from "../../_components/forms";
import { IssueList, KeywordList } from "../../_components/lists";
import {
  DataUntil,
  NotAvailable,
  NumbersNote,
  SeoBadge,
  seoAnchor,
  SourceChip,
} from "../../_components/parts";
import {
  loadClicks,
  loadIssues,
  loadKeywords,
  loadSiteRights,
  loadSites,
} from "../../_lib/data";
import {
  addDays,
  BASE,
  type Better,
  change,
  countText,
  DAYS,
  partsText,
  positionText,
  seoAccess,
  sourceState,
  toolLinks,
} from "../../_lib/model";
import { siteStart } from "../../_lib/start";

export const metadata: Metadata = { title: "Website · Kiganto OS" };

const CHANGED = { better: "Better", worse: "Worse", same: "The same" } as const;

/** One number of the 28 days with what it was in the 28 before. No number is "No data yet", never 0 (G-10). */
function Count({
  label,
  now,
  before,
  better = "higher",
  text,
}: {
  label: string;
  now: number | null | undefined;
  before: number | null | undefined;
  better?: Better;
  text: (n: number) => string;
}) {
  if (now === null || now === undefined)
    return <Figure words="No data yet" label={label} />;
  const move = change(now, before ?? null, better);
  return (
    <Figure
      value={text(now)}
      label={label}
      note={move ? `${CHANGED[move]}, was ${text(before!)}` : null}
    />
  );
}

/** One website: its numbers, its keywords and its issues (docs/02 F13). */
export default async function SitePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams?: SearchParams;
}) {
  const me = await requireMe();
  const { id } = await params;
  if (!seoAccess(me.role) || !UUID.test(id))
    return <NotAvailable what="website" />;
  const sites = await loadSites({ site: id });
  if (sites === null)
    return (
      <ErrorState description="The website could not be loaded. Try again in a moment." />
    );
  const site = sites[0];
  if (!site) return <NotAvailable what="website" />;
  const show = one((await searchParams)?.show);
  const off = show === "off";
  const closed = show === "closed";
  const today = istToday();
  const [known, keywords, issues] = await Promise.all([
    loadSiteRights(id),
    loadKeywords({ site: id }, off ? "off" : "all"),
    loadIssues({ site: id }, closed ? "closed" : "open", today),
  ]);
  const rights = known ?? { write: false, lead: false };
  const options = rights.lead ? await loadBrandsAndOwners() : null;
  const n = site.numbers;
  const from = n?.search_to ? addDays(n.search_to, 1 - DAYS) : null;
  const clicks =
    from && n?.search_to ? await loadClicks(id, from, n.search_to) : null;
  const links = toolLinks(site);
  const visits = sourceState(
    site.ga4_property_id,
    site.ga4_synced_at,
    site.ga4_error,
  );
  const here = `${BASE}/sites/${id}`;
  const owners = withCurrent(
    options?.owners ?? [],
    site.owner && { id: site.owner.id, label: site.owner.name },
  );

  return (
    <Page data-remark-anchor={seoAnchor("site", id, site)}>
      <PageHead
        above={<BackLink href={BASE}>Back to websites</BackLink>}
        title={site.domain}
        lede="How the website is found in Google, the searches it should be found with, and what is wrong on it."
      >
        <div className="flex flex-wrap items-center gap-2">
          <SeoBadge kind="site" id={id} label={site.domain} on={site} />
          <LinkChips label={`Tools of ${site.domain}`} links={links} />
        </div>
      </PageHead>
      {known ? null : <RightsUnknown />}
      <Card>
        <Facts
          rows={[
            ["Brand", brandText(site.brand_id, site.brand?.name ?? null)],
            [
              "Owner",
              site.owner?.name ??
                (site.owner_id ? "Owner hidden" : "No owner yet"),
            ],
            [
              "Search Console",
              <SourceChip
                key="gsc"
                state={sourceState(
                  site.gsc_property,
                  site.gsc_synced_at,
                  site.gsc_error,
                )}
              />,
            ],
            ["Google Analytics", <SourceChip key="ga4" state={visits} />],
          ]}
        />
      </Card>

      <Section id="site-numbers" title="Last 28 days" card={false}>
        <Figures label={`Numbers of ${site.domain}`}>
          <Count
            label="Clicks"
            now={n?.clicks}
            before={n?.clicks_before}
            text={countText}
          />
          <Count
            label="Impressions"
            now={n?.impressions}
            before={n?.impressions_before}
            text={countText}
          />
          <Count
            label="Average position"
            now={n?.avg_position}
            before={n?.avg_position_before}
            better="lower"
            text={positionText}
          />
          <Count
            label="Organic sessions"
            now={n?.sessions}
            before={n?.sessions_before}
            text={countText}
          />
          <Count
            label="Key events"
            now={n?.conversions}
            before={n?.conversions_before}
            text={partsText}
          />
          {n && n.keywords === 0 ? (
            <Figure words="No keywords yet" label="Keywords at target" />
          ) : (
            <Figure
              value={n ? `${n.keywords_at_target} of ${n.keywords}` : null}
              label="Keywords at target"
              note={
                n && n.keywords_unknown > 0
                  ? `${n.keywords_unknown} without a position`
                  : null
              }
            />
          )}
        </Figures>
        <Facts
          rows={[
            [
              "Search data to",
              <DataUntil
                key="d"
                day={n?.search_to}
                days={n?.search_days}
                property={site.gsc_property}
              />,
            ],
            [
              "Visits data to",
              <DataUntil
                key="v"
                day={n?.visits_to}
                days={n?.visits_days}
                property={site.ga4_property_id}
              />,
            ],
          ]}
        />
        {n && !n.visits_to && visits === "read" ? (
          <p className="text-sm">
            Google Analytics answers, but shows no search visits to{" "}
            {site.domain}. Check that the property ID is this website&apos;s.
          </p>
        ) : null}
        <NumbersNote />
      </Section>

      {from ? (
        <Section id="site-clicks" title="Clicks, day by day">
          {clicks === null ? (
            <p role="alert" className="text-sm">
              The clicks of each day could not be loaded. Reload the page to try
              again.
            </p>
          ) : (
            <BarChart
              label={`Clicks on ${site.domain}, the ${DAYS} days up to the last one with data`}
              heads={["Day", "Clicks"]}
              bars={Array.from({ length: DAYS }, (_, i) => {
                const day = addDays(from, i);
                return {
                  key: day,
                  label: formatDate(day),
                  value: clicks.get(day) ?? null,
                  missing: "No data for this day",
                };
              })}
              format={countText}
            />
          )}
        </Section>
      ) : null}

      <Section id="site-keywords" title="Keywords" card={false}>
        <nav aria-label="Filter keywords" className="flex flex-wrap gap-1">
          <FilterLink href={`${here}#site-keywords`} active={!off}>
            Tracked
          </FilterLink>
          <FilterLink href={`${here}?show=off#site-keywords`} active={off}>
            Taken off
          </FilterLink>
        </nav>
        <KeywordList rows={keywords} filter={off ? "off" : "all"} brand={false}>
          {off
            ? "Keywords that are taken off the list show here."
            : "Add the searches this website should be found with."}
        </KeywordList>
        {rights.write ? (
          <FormCard title="Add a keyword">
            <AddKeywordForm siteId={id} lead={rights.lead} />
          </FormCard>
        ) : null}
      </Section>

      <Section id="site-issues" title="Issues" card={false}>
        <nav aria-label="Filter issues" className="flex flex-wrap gap-1">
          <FilterLink href={`${here}#site-issues`} active={!closed}>
            Open
          </FilterLink>
          <FilterLink href={`${here}?show=closed#site-issues`} active={closed}>
            Closed
          </FilterLink>
        </nav>
        <IssueList
          rows={issues}
          today={today}
          title={closed ? "No closed issues" : "No open issues"}
          brand={false}
        >
          {closed
            ? "Issues that are fixed or will not be fixed show here."
            : "Technical problems found on the website show here until they are fixed."}
        </IssueList>
        {rights.write ? (
          <FormCard title="Add an issue">
            <AddIssueForm siteId={id} lead={rights.lead} owners={owners} />
          </FormCard>
        ) : null}
      </Section>

      {rights.lead ? (
        <Section id="site-details" title="Change the website">
          {options ? (
            <SiteForm id={id} start={siteStart(site)} owners={owners} />
          ) : (
            <ErrorState description="The form could not be loaded. Try again in a moment." />
          )}
        </Section>
      ) : null}
    </Page>
  );
}
