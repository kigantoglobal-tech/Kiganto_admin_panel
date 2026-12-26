import type { Metadata } from "next";
import {
  istToday,
  one,
  type SearchParams,
  UUID,
} from "@/app/(app)/decisions/_lib/registers";
import { FilterLink } from "@/app/(app)/tasks/_components/BlockerHandoffNav";
import { brandText } from "@/app/(app)/tasks/_lib/access";
import { ErrorState } from "@/components/data/ErrorState";
import { requireMe } from "@/lib/auth/require-me";
import {
  BackLink,
  Facts,
  PageTitle,
  RightsUnknown,
  Section,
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
  Figure,
  NotAvailable,
  NumbersNote,
  SeoBadge,
  seoAnchor,
  SourceChip,
} from "../../_components/parts";
import { TargetCount } from "../../_components/tables";
import {
  loadIssues,
  loadKeywords,
  loadSiteRights,
  loadSites,
} from "../../_lib/data";
import {
  BASE,
  countText,
  partsText,
  positionText,
  seoAccess,
  sourceState,
} from "../../_lib/model";
import { siteStart } from "../../_lib/start";

export const metadata: Metadata = { title: "Website · Kiganto OS" };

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
    <div
      className="flex flex-col gap-8"
      data-remark-anchor={seoAnchor("site", id, site)}
    >
      <div className="flex flex-col gap-4">
        <div>
          <BackLink href={BASE}>Back to websites</BackLink>
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <PageTitle>{site.domain}</PageTitle>
            <SeoBadge kind="site" id={id} label={site.domain} on={site} />
          </div>
        </div>
        {known ? null : <RightsUnknown />}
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
      </div>

      <Section id="site-numbers" title="Last 28 days">
        <NumbersNote />
        {n && !n.visits_to && visits === "read" ? (
          <p className="text-sm">
            Google Analytics answers, but shows no search visits to{" "}
            {site.domain}. Check that the property ID is this website&apos;s.
          </p>
        ) : null}
        <Facts
          rows={[
            [
              "Clicks",
              <Figure
                key="c"
                now={n?.clicks}
                before={n?.clicks_before}
                text={countText}
              />,
            ],
            [
              "Impressions",
              <Figure
                key="i"
                now={n?.impressions}
                before={n?.impressions_before}
                text={countText}
              />,
            ],
            [
              "Average position",
              <Figure
                key="p"
                now={n?.avg_position}
                before={n?.avg_position_before}
                better="lower"
                text={positionText}
              />,
            ],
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
              "Organic sessions",
              <Figure
                key="s"
                now={n?.sessions}
                before={n?.sessions_before}
                text={countText}
              />,
            ],
            [
              "Key events",
              <Figure
                key="k"
                now={n?.conversions}
                before={n?.conversions_before}
                text={partsText}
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
            ["Keywords at target", <TargetCount key="t" numbers={n} />],
          ]}
        />
      </Section>

      <Section id="site-keywords" title="Keywords">
        <nav aria-label="Filter keywords" className="flex flex-wrap gap-2">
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
          <>
            <h3 className="text-base font-semibold">Add a keyword</h3>
            <AddKeywordForm siteId={id} lead={rights.lead} />
          </>
        ) : null}
      </Section>

      <Section id="site-issues" title="Issues">
        <nav aria-label="Filter issues" className="flex flex-wrap gap-2">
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
          <>
            <h3 className="text-base font-semibold">Add an issue</h3>
            <AddIssueForm siteId={id} lead={rights.lead} owners={owners} />
          </>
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
    </div>
  );
}
