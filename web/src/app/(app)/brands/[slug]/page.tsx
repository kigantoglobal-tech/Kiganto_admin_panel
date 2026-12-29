import { BackLink } from "@/components/layout/BackLink";
import { redirect } from "next/navigation";
import { RequestAccessPanel } from "@/components/access/RequestAccessPanel";
import {
  BrandBilling,
  showsBrandBilling,
} from "@/app/(app)/billing/_components/BrandBilling";
import { adsAccess, periodOf } from "@/app/(app)/agency/ads/_lib/model";
import { influencerAccess } from "@/app/(app)/agency/influencers/_lib/model";
import { BrandSeo } from "@/app/(app)/agency/seo/_components/BrandSeo";
import { seoAccess } from "@/app/(app)/agency/seo/_lib/model";
import { BrandReports } from "@/app/(app)/reports/_components/BrandReports";
import { studioAccess } from "@/app/(app)/studio/_lib/model";
import { ErrorState } from "@/components/data/ErrorState";
import { Page } from "@/components/data/Page";
import { requireMe } from "@/lib/auth/require-me";
import { BrandAlerts, BrandHeader } from "../_components/BrandHeader";
import { BrandContent, showsBrandContent } from "../_components/BrandContent";
import { BrandHistory } from "../_components/BrandHistory";
import { BrandInfluencers } from "../_components/BrandInfluencers";
import { BrandOverview } from "../_components/BrandOverview";
import { BrandPartTabs, BrandTabs } from "../_components/BrandParts";
import { BrandStudio } from "../_components/BrandStudio";
import { BrandWork } from "../_components/BrandWork";
import { brandParts, brandTabs, groupOf, pickTab } from "../_lib/brand";
import { loadBrand, loadBrandHeader, mayEditBrand } from "../_lib/brand-data";
import { AdsTab } from "./_components/Ads";
import { BudgetTab } from "./_components/Budget";
import { CompetitorsTab } from "./_components/Competitors";
import { ScopeTab } from "./_components/ScopeTab";

/**
 * One brand (docs/02 F7, docs/09 §3): this brand's alerts, its name and the
 * five tabs, with the parts of a tab below them. The header carries the brand's remark badge and is the anchor a deep
 * link (?thread=) scrolls to and outlines (N2). A brand RLS does not return
 * shows the no-access panel with "Request access" (F17, P1-T17): only who
 * decides is sent to the browser, never the brand's name or anything else
 * about it (N3), and the panel is the same whether or not the brand exists.
 * An id in place of the slug (the links of alerts and notifications) opens the
 * same page at its slug with the query kept, or the same no-access panel.
 * The Portal Admin gets the plain panel, without "Request access" (docs/04 §1).
 */
export default async function BrandPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const me = await requireMe();
  const slug = decodeURIComponent((await params).slug);
  const query = (await searchParams) ?? {};
  const brand = await loadBrand(me, slug);
  if (brand === "error")
    return <ErrorState title="This brand could not be loaded" />;
  if (!brand) {
    return (
      <RequestAccessPanel
        scopeType="brand"
        reference={slug}
        canRequest={me.role !== "portal_admin"}
        actions={
          <BackLink
            href="/brands"
            className="text-link text-sm font-medium underline underline-offset-4"
          >
            Back to brands
          </BackLink>
        }
      />
    );
  }
  if (slug !== brand.slug) {
    const kept = new URLSearchParams(
      Object.entries(query).flatMap(([name, value]) =>
        [value ?? []].flat().map((one) => [name, one]),
      ),
    ).toString();
    redirect(
      `/brands/${encodeURIComponent(brand.slug)}${kept ? `?${kept}` : ""}`,
    );
  }
  const from = first(query.from);
  const to = first(query.to);
  const [header, mayEdit] = await Promise.all([
    loadBrandHeader(me, brand.id),
    mayEditBrand(me, brand.id),
  ]);
  // Also hidden from a member who may not read this brand's contracts and
  // invoices (a former Account Manager): the tab would say there are none.
  // Ads is hidden from the roles docs/04 §3 gives no ads: it would look empty.
  const hidden = [
    ...(showsBrandBilling(me.role, brand.kind) && header.contracts !== "hidden"
      ? []
      : ["billing"]),
    ...(adsAccess(me.role) ? [] : ["ads"]),
    // Sales Ops and Finance read brands but not the agency's work (docs/04 §3).
    ...(seoAccess(me.role) ? [] : ["seo"]),
    ...(showsBrandContent(me.role) ? [] : ["content"]),
    ...(influencerAccess(me.role) ? [] : ["influencers"]),
    ...(studioAccess(me.role) ? [] : ["studio"]),
  ];
  const part = pickTab(
    brand.kind,
    first(query.tab),
    { workDates: Boolean(from || to), line: Boolean(first(query.line)) },
    hidden,
  );
  const group = groupOf(part);
  const { parts, others } = brandParts(
    brand.kind,
    part,
    hidden,
    header.services?.flatMap((s) => s.department ?? []) ?? null,
  );
  const tabs = brandTabs();
  return (
    <Page>
      <div className="flex min-w-0 flex-col gap-5">
        <BrandAlerts
          slug={brand.slug}
          view={part === "work" ? { tab: part, from, to } : { tab: part }}
          alerts={header.alerts}
        />
        <BrandHeader brand={brand} />
        <div className="flex min-w-0 flex-col gap-2">
          <BrandTabs
            slug={brand.slug}
            tabs={tabs}
            current={group}
            deeper={part !== group}
          />
          <BrandPartTabs
            slug={brand.slug}
            tab={tabs.find((one) => one.id === group)?.label ?? ""}
            parts={parts}
            others={others}
            current={part}
          />
        </div>
      </div>
      {/* A new part: add it to PARTS in _lib/brand.ts and its panel here. */}
      {part === "overview" ? (
        <BrandOverview
          me={me}
          brand={brand}
          header={header}
          mayEdit={mayEdit}
          // "Files and links" was a tab of its own until P5-B2.
          editLinks={
            first(query.edit) === "links" || first(query.tab) === "links"
          }
          issueParam={first(query.issue)}
        />
      ) : null}
      {part === "scope" ? (
        <ScopeTab
          me={me}
          brand={brand}
          services={header.services}
          lineParam={first(query.line)}
        />
      ) : null}
      {/* P1-T26: the brand's AM, the Founder and the Business Head; others get the tasks they can read. */}
      {part === "work" ? (
        <BrandWork brand={brand} fromParam={from} toParam={to} />
      ) : null}
      {part === "content" ? <BrandContent brand={brand} /> : null}
      {part === "seo" ? (
        <BrandSeo brand={{ id: brand.id, name: brand.name }} />
      ) : null}
      {part === "ads" ? (
        <AdsTab brand={brand} period={periodOf(first(query.period))} />
      ) : null}
      {part === "influencers" ? <BrandInfluencers brand={brand} /> : null}
      {part === "studio" ? <BrandStudio brand={brand} /> : null}
      {part === "competitors" ? <CompetitorsTab me={me} brand={brand} /> : null}
      {part === "budget" ? <BudgetTab brand={brand} /> : null}
      {part === "reports" ? <BrandReports brand={brand} /> : null}
      {part === "billing" ? (
        <BrandBilling
          brand={{
            id: brand.id,
            slug: brand.slug,
            name: brand.name,
            kind: brand.kind,
            status: brand.status,
          }}
        />
      ) : null}
      {part === "history" ? (
        <BrandHistory me={me} brand={brand} mayEdit={mayEdit} />
      ) : null}
    </Page>
  );
}

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}
